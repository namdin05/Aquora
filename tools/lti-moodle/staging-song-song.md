# Bản thử LTI trên staging song song (SCRUM-349, demo 19/12)

Mục tiêu: chạy bản thử LTI với Moodle thật của khoa (fit@hcmus, Moodle 4.3 trở lên) mà không đụng staging đang chạy. Staging chỉ deploy từ `main`, nhánh `spike/SCRUM-279-lti-prototype` không merge vào `main`, nên bản thử có API và web riêng:

| Phần     | Staging đang chạy (giữ nguyên)                  | Bản thử LTI (mới)                                                               |
| -------- | ----------------------------------------------- | ------------------------------------------------------------------------------- |
| API      | `aquora-api-staging` trên Render, image từ GHCR | Web Service mới `aquora-api-lti` trên Render, build từ nhánh spike              |
| Web      | Vercel, bản production của dự án web            | Vercel preview của nhánh spike, `NEXT_PUBLIC_API_URL` trỏ API mới               |
| Database | Supabase `aquora-staging`                       | Dùng chung `aquora-staging` (nhánh spike không thêm bảng, không thêm migration) |
| Redis    | `aquora-redis-staging`                          | Không dùng (dùng chung sẽ trộn sự kiện Socket.IO của hai API)                   |

Mọi việc dưới đây cần tài khoản Render, Vercel, Supabase của chủ dự án. Không dán khoá, mật khẩu, chuỗi kết nối vào chat với agent. Hướng dẫn cho thầy điền form trên Moodle của khoa: [huong-dan-moodle-khoa.md](huong-dan-moodle-khoa.md).

## Dữ liệu thật trên staging

`docs/staging.md` ghi staging không chứa dữ liệu thật. Bản thử phá lệ này có giới hạn: Moodle của khoa gửi họ tên, email thật của người bấm vào hoạt động, Aquora tạo tài khoản theo email đó. Vì vậy:

- Chỉ dùng **một khoá học thử** có thầy và thành viên nhóm, không dùng khoá học có sinh viên thật.
- API chỉ nhận email thuộc `LTI_EMAIL_DOMAINS` (mặc định `hcmus.edu.vn` và mọi tên miền con như `fit.hcmus.edu.vn`, `student.hcmus.edu.vn`). Ghép tài khoản theo đúng email (không gộp `x@fit.hcmus.edu.vn` với `x@hcmus.edu.vn`).
- Tài khoản do bản thử tạo có `user_metadata.created_via = 'lti-moodle'`. Sau demo chạy [cleanup-lti-accounts.sql](cleanup-lti-accounts.sql) trên `aquora-staging` (mục 7).

## Danh sách việc

### 0. Kiểm trước

- [ ] Nhánh spike không đổi schema so với `main`: `git diff --stat origin/main...origin/spike/SCRUM-279-lti-prototype -- apps/api/prisma` phải rỗng (09/12: rỗng). Nếu `main` có migration mới sau ngày tách nhánh thì API mới vẫn chạy được (Prisma chỉ đọc các cột nó biết), nhưng nên rebase nhánh spike trước demo.

### 1. Khoá LTI (trên máy của chủ dự án)

- [ ] Tạo khoá riêng mới cho staging, không dùng lại khoá của máy dev:

  ```bash
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out ~/aquora-lti-staging.pem
  ```

- [ ] Giữ tệp ngoài repo. Chỉ dán nội dung tệp vào biến `LTI_PRIVATE_KEY` trên Render (Render nhận giá trị nhiều dòng; hoặc một dòng với `\n`). Không đặt ở Vercel, không gửi qua chat.

### 2. Supabase `aquora-staging`

- [ ] **Storage → New bucket**: tên `lti-prototype`, **tắt Public bucket**. API lưu liên kết cột điểm Moodle ở tệp `line-items.json` trong bucket này; Render Free xoá đĩa mỗi lần deploy hay ngủ dậy, thiếu bucket thì sau mỗi lần khởi động lại điểm không về sổ điểm cho tới khi người học mở lại hoạt động.
- [ ] Lấy id tổ chức HCMUS trên staging (bảng `organizations`, tên "Trường Đại học Khoa học Tự nhiên, ĐHQG TP.HCM"; seed đặt `0a000000-0000-4000-8000-000000000001`). Người học tạo từ Moodle được thêm vào tổ chức này với vai trò Người học; thiếu thì họ thấy "Trang này chỉ có trong tổ chức".
- [ ] Không cần sửa Authentication → URL Configuration: phiên chuyển bằng `verifyOtp` với `token_hash`, không đi qua liên kết chuyển hướng. API tạo `token_hash` bằng `admin.generateLink`, không gửi email nên không tốn hạn mức SMTP.

### 3. Render: Web Service `aquora-api-lti`

- [ ] **New → Web Service → Build and deploy from a Git repository**, chọn repo `namdin05/aquora` (cấp quyền cho Render GitHub App nếu Render hỏi), **Branch** `spike/SCRUM-279-lti-prototype`.
- [ ] **Runtime** Docker, **Dockerfile Path** `docker/api.Dockerfile`, **Docker Build Context Directory** `.` (gốc repo). Image build khoảng 5–8 phút.
- [ ] **Region** Singapore. **Instance Type** Free để thử; **ngày demo nâng lên Starter** (gói Free ngủ sau 15 phút, lần mở đầu chờ khoảng một phút, Moodle có thể báo hết giờ).
- [ ] **Health Check Path** `/api/v1/health`. **Auto-Deploy**: On Commit (chỉ nhánh spike, không ảnh hưởng staging).
- [ ] **Environment** (chép từ `aquora-api-staging` các biến chung, trừ `REDIS_URL`):

  | Biến                  | Giá trị                                                                                                              |
  | --------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | `NODE_ENV`            | `production`                                                                                                         |
  | `TRUST_PROXY`         | `1`                                                                                                                  |
  | `DATABASE_URL`        | như `aquora-api-staging`                                                                                             |
  | `SUPABASE_URL`        | như `aquora-api-staging`                                                                                             |
  | `SUPABASE_SECRET_KEY` | như `aquora-api-staging`                                                                                             |
  | `SUPABASE_JWKS_URL`   | như `aquora-api-staging`                                                                                             |
  | `WEB_ORIGIN`          | địa chỉ preview của nhánh spike (mục 4), ví dụ `https://<dự án>-git-spike-scrum-279-lti-prototype-<team>.vercel.app` |
  | `REDIS_URL`           | **không đặt**                                                                                                        |
  | `AUTH_DEV_BYPASS`     | **không đặt** (API từ chối khởi động nếu bật ở production)                                                           |
  | `LTI_PRIVATE_KEY`     | nội dung `~/aquora-lti-staging.pem` (mục 1)                                                                          |
  | `LTI_KEY_ID`          | `aquora-lti-staging-1`                                                                                               |
  | `LTI_TOOL_URL`        | `https://aquora-api-lti.onrender.com/api/v1/lti/launch` (địa chỉ thật Render cấp)                                    |
  | `LTI_WEB_URL`         | như `WEB_ORIGIN`                                                                                                     |
  | `LTI_STATE_BUCKET`    | `lti-prototype`                                                                                                      |
  | `LTI_ORG_ID`          | id tổ chức HCMUS trên staging (mục 2)                                                                                |
  | `LTI_EMAIL_DOMAINS`   | `hcmus.edu.vn` (bỏ trống cũng là giá trị này)                                                                        |
  | `LTI_PLATFORMS`       | mảng JSON các Moodle được nhận (mục 5); lúc đầu `[]` hoặc Moodle Docker                                              |

  `SENTRY_DSN` không cần. Không đặt `GEMINI_API_KEY`.

- [ ] Kiểm tra: `https://<api>/api/v1/health` trả `"status":"ok"` và `"supabaseAdmin":"configured"`; `https://<api>/api/v1/lti/jwks` trả một khoá có `kid` = `LTI_KEY_ID`.

### 4. Vercel: preview của nhánh spike

- [ ] Dự án web trên Vercel → **Settings → Environment Variables** → thêm cho **Preview**, ô **Git Branch** chọn `spike/SCRUM-279-lti-prototype`:
  - `NEXT_PUBLIC_API_URL` = `https://<api Render ở mục 3>/api/v1`
  - `NEXT_PUBLIC_AUTH_DEV_BYPASS` = `false`
- [ ] Kiểm `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` có cho Preview (giá trị của `aquora-staging`); chưa có thì thêm cho Preview, cùng nhánh.
- [ ] **Deployments** → bản mới nhất của nhánh spike → **Redeploy** (biến `NEXT_PUBLIC_*` gắn lúc build).
- [ ] **Settings → Deployment Protection**: tắt **Vercel Authentication** trong thời gian thử và demo (sinh viên, thầy trên Moodle không có tài khoản Vercel). Việc này mở cả các preview khác của dự án; bật lại sau demo.
- [ ] Chép địa chỉ nhánh ổn định (**Domains** của deployment, dạng `…-git-spike-scrum-279-lti-prototype-….vercel.app`) vào `WEB_ORIGIN`, `LTI_WEB_URL` trên Render.

### 5. Đăng ký Moodle trong `LTI_PLATFORMS`

Mỗi Moodle là một phần tử, giá trị lấy từ **View configuration details** của công cụ Aquora trên Moodle đó:

```json
[
  {
    "issuer": "<Platform ID>",
    "clientId": "<Client ID>",
    "deploymentId": "<Deployment ID>",
    "authUrl": "<Authentication request URL>",
    "tokenUrl": "<Access token URL>",
    "jwksUrl": "<Public keyset URL>"
  }
]
```

- [ ] Moodle của khoa: khi thầy gửi lại các giá trị (hướng dẫn mục 3), thêm phần tử, **Save Changes** trên Render (Render tự deploy lại, khoảng 1–2 phút), báo thầy.
- [ ] Moodle Docker (dự phòng, mục 6): thêm phần tử thứ hai. Hai Moodle chạy song song; API chọn theo `iss` khi đăng nhập.

### 6. Moodle Docker trỏ vào API trên Render (dự phòng)

Render phải gọi được JWKS, token và cột điểm của Moodle, nên Moodle Docker cần địa chỉ HTTPS công khai qua một đường hầm, và địa chỉ đó phải là `wwwroot` của Moodle (Moodle ghi `wwwroot` vào `iss` và vào URL cột điểm).

- [ ] Cài và chạy đường hầm (máy chủ dự án, cửa sổ terminal riêng, giữ chạy suốt buổi):

  ```bash
  brew install cloudflared
  ```

  ```bash
  cloudflared tunnel --url http://localhost:8000
  ```

  Chép địa chỉ `https://<tên>.trycloudflare.com` nó in ra. Địa chỉ đổi mỗi lần chạy lại; muốn cố định thì dùng named tunnel với tên miền trên Cloudflare.

- [ ] Sửa `~/Code/aquora-moodle/moodle/config.php`, ngay sau khối `if (strpos($_SERVER['HTTP_HOST'], '.gitpod.io') …) { … } else { … }`:

  ```php
  // Bản thử LTI qua đường hầm: Render gọi được JWKS, token, cột điểm. Xoá hai dòng này để quay lại localhost:8000.
  $CFG->wwwroot = 'https://<tên>.trycloudflare.com';
  $CFG->sslproxy = true;
  ```

  Rồi xoá cache: `bin/moodle-docker-compose exec webserver php admin/cli/purge_caches.php` (trong `~/Code/aquora-moodle/moodle-docker`, sau `source ../env.sh`).

- [ ] Đăng ký công cụ thứ hai trỏ vào Render, không đụng công cụ "Aquora" trỏ vào máy:

  ```bash
  bin/moodle-docker-compose exec webserver php aquora-setup-moodle.php --password="$MOODLE_USER_PASS" --tool-name="Aquora staging" --api=https://<api> --api-internal=https://<api>
  ```

  Dòng cuối in sẵn một phần tử của `LTI_PLATFORMS`: thêm vào biến trên Render (mục 5).

- [ ] Mở Moodle bằng địa chỉ đường hầm, thêm hoạt động "Aquora staging" bằng **Chọn nội dung**, chạy kịch bản demo ở [README.md](README.md) mục 4.

### 7. Giảng viên trên Aquora

Bản thử không tự nâng quyền: người bấm hoạt động với vai trò Teacher trên Moodle được tạo tài khoản (nếu chưa có) nhưng **không** được thêm vào tổ chức. Để giảng viên tạo quiz, giao bài và chọn bài bằng Deep Linking:

- [ ] Giảng viên bấm hoạt động Aquora bất kỳ một lần (tạo tài khoản theo email Moodle).
- [ ] Chủ dự án chạy trong SQL Editor của `aquora-staging` (thay email và id tổ chức):

  ```sql
  insert into public.org_members (id, org_id, account_id, email, name, role, status, invited_at, expires_at, responded_at)
  select gen_random_uuid(), '<id tổ chức>', a.id, a.email, a.name, 'TEACHER', 'JOINED', now(), now(), now()
  from public.accounts a where a.email = '<email Moodle của giảng viên>'
  on conflict (org_id, email) do update set role = 'TEACHER', status = 'JOINED', account_id = excluded.account_id;
  update public.accounts set active_org_id = '<id tổ chức>' where email = '<email Moodle của giảng viên>';
  ```

- [ ] Giảng viên mở lại hoạt động từ Moodle (vào Aquora ở giao diện Giảng viên), tạo quiz, giao bài **qua link** (không chọn lớp: người học từ Moodle không phải thành viên lớp Aquora).
- [ ] Trên Moodle: thêm hoạt động, **Chọn nội dung**, chọn bài vừa giao.

### 8. Sau demo

- [ ] Chạy [cleanup-lti-accounts.sql](cleanup-lti-accounts.sql) trong SQL Editor của `aquora-staging`: bước 1 xem trước, bước 2 xoá (tài khoản Supabase, dòng `accounts`, thành viên tổ chức, lượt làm, quiz, bài giao của các tài khoản do Moodle tạo), bước 3 kiểm lại. Xoá tệp `line-items.json` hoặc cả bucket `lti-prototype`.
- [ ] Tạm dừng (**Suspend**) hoặc xoá Web Service `aquora-api-lti` trên Render; bật lại Vercel Authentication; xoá các biến Preview của nhánh spike.
- [ ] Nhờ thầy xoá công cụ Aquora trên Moodle của khoa (hướng dẫn mục 6). Moodle Docker: bỏ hai dòng đã thêm trong `config.php`, xoá cache.
- [ ] Xoá `~/aquora-lti-staging.pem`.

## Đã thử trên máy (09/12)

API trên máy trỏ vào GoTrue (Supabase Auth) chạy riêng trong Docker cùng Postgres Docker, web tắt `AUTH_DEV_BYPASS`, Moodle Docker 5.3:

- Sinh viên `lan.pham@fit.hcmus.edu.vn` chưa có tài khoản: launch tạo người dùng Supabase (`created_via: lti-moodle`) và dòng `accounts` cùng id, thêm vào tổ chức với vai trò Người học; web nhận `token_hash`, `verifyOtp` cấp phiên thật (`amr: otp`, không có khoá dev), mở trang bài được giao.
- Làm bài, nộp bằng phiên đó; giảng viên đóng bài, sổ điểm Moodle hiện 5.00.
- `cleanup-lti-accounts.sql` xoá đúng một tài khoản do Moodle tạo cùng lượt làm và dòng thành viên; ba tài khoản mẫu còn nguyên.

Chưa thử: deploy thật trên Render và Vercel, đường hầm cho Moodle Docker, Moodle của khoa. Các bước đó cần tài khoản của chủ dự án.
