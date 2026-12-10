# Bản thử LTI 1.3: Aquora trong Moodle (SCRUM-349)

Nhánh `spike/SCRUM-279-lti-prototype`, **không merge `main`**: mô-đun `apps/api/src/modules/lti` nằm ngoài `structure.json` nên `api:check-structure` đỏ, và chưa có ADR-0011. Thiết kế và kết quả: `docs/research/lti-moodle.md` (mục 7 kế hoạch, mục 10 kết quả bản thử).

Luồng chạy được:

1. Sinh viên đăng nhập Moodle, bấm hoạt động **Aquora · Bài kiểm tra CSC10004**.
2. Moodle gửi OIDC login tới API, API chuyển sang `auth.php` của Moodle, Moodle POST `id_token` về `/api/v1/lti/launch`.
3. API kiểm `id_token` (`jose`, bảng kiểm mục 2.4), ghép tài khoản theo email (chưa có thì tạo, khi API có Supabase), tạo vé 60 giây, chuyển sang web `/lti/launch#t=<vé>`.
4. Web đổi vé: API có Supabase thì nhận `token_hash` của `generateLink` và gọi `verifyOtp` để có phiên Supabase thật; máy dev không Supabase thì nhận id tài khoản cho chế độ `AUTH_DEV_BYPASS`. Mở trang làm bài; giảng viên mở màn theo dõi bài.
5. Giảng viên đóng bài trên Aquora: API xin token AGS bằng `client_assertion`, gửi Score `grade10` (thang 10) về cột điểm Moodle.

Deep Linking (thêm hoạt động không cần gõ mã bài):

1. Giảng viên thêm External tool "Aquora" vào khoá học, bấm **Select content**.
2. Moodle mở hộp thoại (iframe), gửi `LtiDeepLinkingRequest` qua cùng luồng login, launch; API lưu phiên chọn bài 30 phút, chuyển sang web `/lti/deep-link?c=<id>` bằng vé như trên.
3. Web liệt kê bài đang mở của giảng viên (`GET /assignments?status=OPEN`). Giảng viên chọn một bài, bấm **Thêm vào Moodle**.
4. API ký `LtiDeepLinkingResponse` (một `ltiResourceLink`, custom `aquora_assignment`, `lineItem.scoreMaximum` 10); web tự POST trường `JWT` về `deep_link_return_url`.
5. Moodle kiểm chữ ký bằng JWKS của Aquora, đóng hộp thoại, điền sẵn tên hoạt động, Custom parameters và điểm tối đa 10. Giảng viên bấm Lưu.

Mọi thứ chạy trên máy: Moodle Docker, Postgres Docker của Aquora. **Không ghi gì vào Supabase dev dùng chung.**

**Quay clip demo (Moodle Docker): dựng lại sạch bằng một lệnh** từ gốc repo, rồi quay theo [demo/kich-ban-clip.md](demo/kich-ban-clip.md):

```bash
tools/lti-moodle/demo/demo.sh up
```

Lệnh làm hết mục 1 đến 3 dưới đây: tải Moodle nếu chưa có, tạo mật khẩu thử và khoá RSA, database `aquora_lti` mới với seed HCMUS và quiz clip "Ngăn xếp và hàng đợi", Moodle có khoá học CSC10004 và tool Aquora (chưa có hoạt động), API và web bản production. Chạy lại trước mỗi lần quay để về trạng thái sạch. `demo.sh status`, `demo.sh stop` (dừng API, web), `demo.sh down` (xoá container, volume Moodle và database `aquora_lti`). Lệnh không sửa `apps/api/.env`, `apps/web/.env.local` và đặt rỗng mọi biến Supabase cho API, seed, web.

Demo trên Moodle của khoa (dời sang cuối Sprint 3): API riêng trên Render và preview Vercel của nhánh này, dùng chung Supabase `aquora-staging`, không đụng staging đang chạy. Việc của chủ dự án: [staging-song-song.md](staging-song-song.md); hướng dẫn thầy điền form trên Moodle: [huong-dan-moodle-khoa.md](huong-dan-moodle-khoa.md); xoá tài khoản tạo từ Moodle sau demo: [cleanup-lti-accounts.sql](cleanup-lti-accounts.sql).

## Tệp

| Tệp                                                              | Việc                                                                                                                                                                       |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/modules/lti/lti.service.ts`                        | Login OIDC, kiểm `id_token`, nhiều Moodle (`LTI_PLATFORMS`), tạo tài khoản theo email, vé một lần, JWKS, token AGS, gửi Score khi `assignment.closed`, Deep Linking        |
| `apps/api/src/modules/lti/lti.controller.ts`                     | `GET /lti/jwks`, `GET/POST /lti/login`, `POST /lti/launch`, `POST /lti/tickets/redeem`; cần đăng nhập: `GET /lti/deep-links/{id}`, `POST /lti/deep-links/{id}/response`    |
| `apps/api/src/modules/lti/lti.service.spec.ts`                   | 77 unit test, gồm từng trường hợp `id_token` sai, Deep Linking, chuyển phiên Supabase, tên miền email, nhiều Moodle                                                        |
| `apps/api/src/infrastructure/supabase/supabase-admin.service.ts` | Thêm `magicLinkTokenHash` (`generateLink`), `createdVia`, `metadata` khi tạo người dùng                                                                                    |
| `apps/api/src/config/env.validation.ts`                          | Biến `LTI_*` (tuỳ chọn; thiếu thì `/lti/*` trả 503)                                                                                                                        |
| `apps/web/src/app/(public)/lti/launch/page.tsx`                  | Đổi vé, `verifyOtp` lấy phiên Supabase (hoặc tài khoản dev trên máy), chọn giao diện Giảng viên hay Người học, mở bài                                                      |
| `apps/web/src/app/(public)/lti/deep-link/page.tsx`               | Màn chọn bài trong hộp thoại Moodle, gửi `JWT` về Moodle                                                                                                                   |
| `tools/lti-moodle/setup-moodle.php`                              | Dựng Moodle bằng CLI: người dùng (cả `lan.pham@fit.hcmus.edu.vn`), khoá học, ghi danh, đăng ký tool (`--tool-name`), hoạt động; in biến `LTI_*` và phần tử `LTI_PLATFORMS` |
| `tools/lti-moodle/staging-song-song.md`                          | Danh sách việc của chủ dự án: Render, Vercel, Supabase staging, đường hầm cho Moodle Docker, dọn sau demo                                                                  |
| `tools/lti-moodle/huong-dan-moodle-khoa.md`                      | Hướng dẫn thầy thêm Aquora vào khoá học trên Moodle của khoa                                                                                                               |
| `tools/lti-moodle/cleanup-lti-accounts.sql`                      | Xoá tài khoản do Moodle tạo trên `aquora-staging` (chủ dự án chạy)                                                                                                         |
| `tools/lti-moodle/probes/ags-probe.mjs`                          | Gọi AGS trực tiếp: thử quy đổi thang điểm và luật `timestamp` của Moodle                                                                                                   |
| `tools/lti-moodle/probes/generatelink-probe.mjs`                 | Thử `createUser`, `generateLink`, `verifyOtp` trên GoTrue chạy riêng (phương án A, báo cáo 4.4)                                                                            |
| `tools/lti-moodle/demo/*.jpg`                                    | Ảnh các bước demo                                                                                                                                                          |
| `tools/lti-moodle/demo/demo.sh`                                  | Dựng lại sạch bằng một lệnh cho clip demo: Postgres, seed, quiz clip, Moodle, API, web (`up`, `status`, `stop`, `down`)                                                    |
| `tools/lti-moodle/demo/seed-demo.mjs`                            | Quiz "Ngăn xếp và hàng đợi" 6 câu, 5 dạng, giao cho CSC10004 · Nhóm 2 (gọi API ở chế độ dev)                                                                               |
| `tools/lti-moodle/demo/kich-ban-clip.md`                         | Kịch bản quay clip dưới 3 phút, đáp án, danh sách kiểm trước khi quay                                                                                                      |

## 1. Dựng Moodle 5.3 trong Docker

Cần Docker và mạng ổn định (mã Moodle khoảng 300 MB, image PHP khoảng 1 GB). Làm trước buổi demo, không dựng tại chỗ. Thư mục Moodle để **ngoài repo**, ví dụ `~/aquora-moodle`.

```bash
mkdir -p ~/aquora-moodle && cd ~/aquora-moodle
git clone --depth 1 https://github.com/moodlehq/moodle-docker.git
git clone --depth 1 -b MOODLE_503_STABLE https://github.com/moodle/moodle.git
cp moodle-docker/config.docker-template.php moodle/config.php
```

Tệp `~/aquora-moodle/env.sh` (mỗi terminal `source` trước khi gọi `moodle-docker-compose`):

```bash
export MOODLE_DOCKER_WWWROOT=$HOME/aquora-moodle/moodle
export MOODLE_DOCKER_DB=pgsql
export MOODLE_DOCKER_PHP_VERSION=8.4
export COMPOSE_PROJECT_NAME=aquora-moodle
```

Moodle 5.3 cần PHP 8.3 trở lên và có thư mục `public/`; image `moodlehq/moodle-php-apache` đã trỏ web root vào `public/`.

```bash
source ~/aquora-moodle/env.sh && cd ~/aquora-moodle/moodle-docker
bin/moodle-docker-compose up -d
bin/moodle-docker-wait-for-db
bin/moodle-docker-compose exec webserver php admin/cli/install_database.php --agree-license \
  --fullname="Moodle HCMUS (dev)" --shortname=HCMUS --adminemail=moodle-admin@hcmus.edu.vn --adminpass='<mật khẩu admin>'
```

Moodle ở http://localhost:8000. Mật khẩu admin và mật khẩu người dùng thử ghi vào `~/aquora-moodle/secrets.env` (`chmod 600`), không đưa vào repo.

## 2. Chuẩn bị Aquora

1. Postgres Docker theo `docs/testing/e2e.md` mục 2 (container `aquora-e2e-pg`, cổng 55432). Bản thử dùng database riêng để không đụng dữ liệu e2e:

   ```bash
   docker exec aquora-e2e-pg createdb -U postgres aquora_lti
   export DATABASE_URL=postgresql://postgres@localhost:55432/aquora_lti DIRECT_URL=postgresql://postgres@localhost:55432/aquora_lti
   pnpm nx run api:db-migrate && pnpm nx run api:db-seed
   ```

2. Khoá RSA của tool, để ngoài repo:

   ```bash
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out ~/aquora-moodle/aquora-lti-key.pem
   chmod 600 ~/aquora-moodle/aquora-lti-key.pem
   ```

3. `apps/web/.env.local`:

   ```bash
   NEXT_PUBLIC_API_URL=http://localhost:3333/api/v1
   NEXT_PUBLIC_AUTH_DEV_BYPASS=true
   ```

4. `apps/api/.env` (đã có trong `.gitignore`). Các biến `LTI_CLIENT_ID`, `LTI_DEPLOYMENT_ID` lấy ở bước 3; khoá riêng viết một dòng, xuống dòng thành `\n` (`awk 'BEGIN{ORS="\\n"} {print}' ~/aquora-moodle/aquora-lti-key.pem`):

   ```bash
   DATABASE_URL=postgresql://postgres@localhost:55432/aquora_lti
   DIRECT_URL=postgresql://postgres@localhost:55432/aquora_lti
   AUTH_DEV_BYPASS=true
   WEB_ORIGIN=http://localhost:3000
   LTI_PLATFORM_ISSUER=http://localhost:8000
   LTI_CLIENT_ID=<từ bước 3>
   LTI_DEPLOYMENT_ID=<từ bước 3>
   LTI_PLATFORM_AUTH_URL=http://localhost:8000/mod/lti/auth.php
   LTI_PLATFORM_TOKEN_URL=http://localhost:8000/mod/lti/token.php
   LTI_PLATFORM_JWKS_URL=http://localhost:8000/mod/lti/certs.php
   LTI_TOOL_URL=http://localhost:3333/api/v1/lti/launch
   LTI_KEY_ID=aquora-dev-1
   LTI_STATE_FILE=/Users/<bạn>/aquora-moodle/aquora-lti-state.json
   LTI_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----\n"
   ```

   `LTI_STATE_FILE` giữ liên kết cột điểm Moodle (lineitem, `sub` của sinh viên) qua các lần API khởi động lại. Bỏ trống thì chỉ giữ trong bộ nhớ: khởi động lại API thì sinh viên phải mở lại hoạt động trước khi giảng viên đóng bài.

5. Chạy API và web trực tiếp trên máy (không trong Docker), để cả trình duyệt lẫn API gọi được `localhost:8000`:

   ```bash
   pnpm nx serve api
   ```

   ```bash
   pnpm nx dev @aquora/web
   ```

6. Giảng viên mẫu giao một bài cho lớp CSC10004 · Nhóm 2 (quiz "Cây AVL và cây đỏ-đen"), ghi lại `id`:

   ```bash
   curl -s -X POST http://localhost:3333/api/v1/assignments -H 'X-Dev-Account-Id: 0b000000-0000-4000-8000-000000000001' -H 'Content-Type: application/json' -d '{"quizId":"0c000000-0000-4000-8000-000000000001","classId":"0d000000-0000-4000-8000-000000000001"}'
   ```

## 3. Đăng ký Aquora trên Moodle

`setup-moodle.php` làm thay các bước bấm tay ở báo cáo mục 7.1 (bước 4, 5, 10 đến 12). Chạy lại được nhiều lần.

```bash
source ~/aquora-moodle/env.sh && source ~/aquora-moodle/secrets.env
cp tools/lti-moodle/setup-moodle.php ~/aquora-moodle/moodle/aquora-setup-moodle.php
cd ~/aquora-moodle/moodle-docker
bin/moodle-docker-compose exec webserver php aquora-setup-moodle.php --password="$MOODLE_USER_PASS" --assignment=<id bài giao ở bước 2.6>
```

Script làm:

| Việc                    | Giá trị                                                                                                                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP security           | Bỏ trống "cURL blocked hosts list" và "cURL allowed ports" (chỉ máy dev) để Moodle gọi được `host.docker.internal:3333`                                                                            |
| Người dùng              | `ha.nt` (Giảng viên), `minh.tran` (ID number 23127001), `trang.lt` (23127002); email `@hcmus.edu.vn` trùng tài khoản mẫu của `db-seed`; cùng mật khẩu thử                                          |
| Khoá học                | `CSC10004` · Cấu trúc dữ liệu và giải thuật; ghi danh thủ công                                                                                                                                     |
| External tool (LTI 1.3) | Tool URL và Redirection URI `http://localhost:3333/api/v1/lti/launch`; Initiate login `…/lti/login`; Keyset URL `http://host.docker.internal:3333/api/v1/lti/jwks`                                 |
| Dịch vụ, quyền riêng tư | AGS "grade sync only"; chia sẻ tên, email: Always; nhận điểm: Always; launch container: New window                                                                                                 |
| Deep Linking            | "Supports Deep Linking (Content-Item Message)" bật; Content Selection URL `http://localhost:3333/api/v1/lti/launch`                                                                                |
| Hoạt động               | Chỉ khi có `--assignment`: "Aquora · Bài kiểm tra CSC10004", điểm tối đa 10, Custom parameters `aquora_assignment=<id>` (vẫn nhận `assignment_id` cũ). Không có thì thêm bằng Deep Linking (mục 4) |

Cuối cùng script in các biến `LTI_*` để chép vào `apps/api/.env`. Moodle dùng id của loại tool làm Deployment ID. Sửa `.env` xong thì khởi động lại API.

Muốn bấm tay thay script: _Site administration > Plugins > Activity modules > External tool > Manage tools > configure a tool manually_, điền như bảng trên, rồi "View configuration details" để lấy Client ID, Deployment ID.

## 4. Kịch bản demo (bản đầu, 09/12)

Kịch bản quay clip cho buổi demo 19/12 (Deep Linking trước, quiz nhiều dạng câu): [demo/kich-ban-clip.md](demo/kich-ban-clip.md). Bảng dưới là bản đầu, dùng hoạt động tạo sẵn bằng `--assignment`.

Dùng hai cửa sổ trình duyệt (hoặc một cửa sổ thường, một cửa sổ ẩn danh) để không phải đăng xuất Moodle giữa chừng.

| Bước | Màn hình                                           | Thao tác và lời nói                                                                                                                     | Ảnh                               |
| ---- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| 1    | Moodle, đăng nhập `minh.tran`, khoá học CSC10004   | "Đây là Moodle của trường, khoá CSC10004 có hoạt động Aquora do giảng viên thêm như mọi External tool."                                 | `demo/01-khoa-hoc-moodle.jpg`     |
| 2    | Bấm hoạt động Aquora                               | Cửa sổ mới mở Aquora, đã đăng nhập đúng Trần Minh, không hỏi mật khẩu Aquora. Chỉ thanh địa chỉ thấy đi qua `/lti/launch`.              | `demo/02-sinh-vien-mo-bai.jpg`    |
| 3    | Aquora, làm 4 câu, nộp                             | "Sinh viên làm bài như bình thường. Kết quả chưa công bố (RB-16)."                                                                      | `demo/03-sinh-vien-nop-bai.jpg`   |
| 4    | Cửa sổ thứ hai: Moodle `ha.nt`, bấm cùng hoạt động | Moodle gửi vai trò Instructor, Aquora mở màn theo dõi bài của giảng viên Nguyễn Thu Hà: 1 bài đã nộp.                                   | `demo/04-giang-vien-theo-doi.jpg` |
| 5    | Aquora, bấm "Đóng bài"                             | "Đóng bài thì Aquora công bố kết quả và đẩy điểm thang 10 về Moodle qua AGS."                                                           |                                   |
| 6    | Moodle: _Grades > Grader report_ của khoá học      | Cột "Aquora · Bài kiểm tra CSC10004": Minh Trần 7.50 (3/4 câu đúng); Thu Trang Lê để trống vì không làm (RB-60: ô trống, không phải 0). | `demo/05-so-diem-moodle.jpg`      |

Phần Deep Linking (thêm sau bước 6, khoảng 1 phút), trước đó giao thêm một bài còn mở (bước 2.6):

| Bước | Màn hình                                                             | Thao tác và lời nói                                                                                                          | Ảnh                                    |
| ---- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| 7    | Moodle `ha.nt`: _Add an activity > Aquora_, bấm **Select content**   | "Giảng viên không cần biết mã bài: chọn bài Aquora ngay trong Moodle." Hộp thoại hiện bài đang mở của giảng viên.            | `demo/06-giang-vien-chon-bai.jpg`      |
| 8    | Chọn bài, bấm **Thêm vào Moodle**                                    | Hộp thoại đóng, Moodle điền sẵn tên hoạt động, tham số `aquora_assignment`, điểm tối đa 10. Bấm _Save and return to course_. | `demo/07-moodle-dien-san.jpg`          |
| 9    | (Tuỳ thời gian) sinh viên mở hoạt động mới, nộp; giảng viên đóng bài | Điểm về cột mới như bước 6.                                                                                                  | `demo/08-diem-hoat-dong-deep-link.jpg` |

Trước khi quay: giao bài mới (bước 2.6) và chạy lại `setup-moodle.php --assignment=<id mới>` để hoạt động trỏ vào bài còn mở; xoá `aquora-lti-state.json` cũ nếu muốn sạch. Log của API in từng bước (`Launch LTI: sinh viên sub=…`, `Đã gửi 1 điểm về Moodle …: 7.5/10 → 200`), có thể chiếu cạnh màn hình.

## 5. Gỡ lỗi

| Hiện tượng                                                    | Nguyên nhân thường gặp                                                                                                                                           |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trang lỗi "Moodle này chưa được đăng ký với Aquora"           | `LTI_PLATFORM_ISSUER` khác `$CFG->wwwroot` (kể cả cổng), hoặc chưa khởi động lại API sau khi sửa `.env`                                                          |
| "Phiên mở từ Moodle đã hết hạn hoặc đã dùng"                  | API khởi động lại giữa login và launch (state trong bộ nhớ), hoặc bấm Back rồi gửi lại form                                                                      |
| "Thông tin mở từ Moodle không hợp lệ"                         | Xem log API dòng `id_token bị từ chối: …` (sai Deployment ID, đồng hồ lệch quá 60 giây…)                                                                         |
| Đóng bài mà sổ điểm trống, log `Moodle từ chối cấp token AGS` | Moodle không tải được JWKS của Aquora: kiểm `bin/moodle-docker-compose exec webserver curl http://host.docker.internal:3333/api/v1/lti/jwks`, bước HTTP security |
| Đóng bài mà không có dòng `Đã gửi … điểm`                     | Sinh viên chưa mở hoạt động từ Moodle (chưa có `sub`), hoặc API khởi động lại khi không đặt `LTI_STATE_FILE`                                                     |
| Moodle trả 409 khi gửi điểm                                   | Bản Score có `timestamp` không mới hơn bản đã ghi, tính theo **giây** (mục 10 của báo cáo)                                                                       |
| Bấm "Select content" mà không có gì                           | Tool chưa bật Deep Linking: chạy lại `setup-moodle.php`. Hộp thoại hiện trang lỗi Aquora "Chỉ giảng viên…" khi người bấm không có vai trò Instructor             |
| Hộp chọn bài báo "Phiên chọn bài từ Moodle đã hết hạn…"       | Quá 30 phút, API khởi động lại, hoặc đã gửi một lần: đóng hộp, bấm "Select content" lại                                                                          |
| Moodle báo lỗi sau "Thêm vào Moodle"                          | Moodle không tải được JWKS của Aquora (như dòng AGS ở trên) hoặc Client ID trong `.env` khác tool                                                                |
| Trình duyệt chặn cửa sổ mới                                   | Cho phép popup với `localhost:8000`, hoặc mở thẳng `http://localhost:8000/mod/lti/view.php?id=<cmid>`                                                            |

## 6. Kịch bản thử (probes)

Thang điểm và luật `timestamp` của Moodle:

```bash
LTI_KEY_FILE=~/aquora-moodle/aquora-lti-key.pem LTI_CLIENT_ID=<Client ID> node tools/lti-moodle/probes/ags-probe.mjs '<lineitem URL>' <userId Moodle> 7.5 10
```

Lineitem URL và `userId` lấy trong `aquora-lti-state.json`. Đổi điểm tối đa của hoạt động trên Moodle (ví dụ 100) trước khi chạy để thấy quy đổi.

Bàn giao phiên Supabase (`generateLink`) trên GoTrue chạy riêng, database tạm trong `aquora-e2e-pg`:

```bash
docker exec aquora-e2e-pg createdb -U postgres gotrue_lti
docker exec aquora-e2e-pg psql -U postgres -d gotrue_lti -c 'create schema auth'
openssl rand -hex 32 > ~/aquora-moodle/gotrue-jwt-secret
docker run -d --name aquora-gotrue-lti -p 127.0.0.1:59999:9999 -e GOTRUE_API_HOST=0.0.0.0 -e PORT=9999 -e API_EXTERNAL_URL=http://localhost:59999 -e GOTRUE_DB_DRIVER=postgres -e 'DATABASE_URL=postgres://postgres@host.docker.internal:55432/gotrue_lti?sslmode=disable&search_path=auth' -e GOTRUE_DB_NAMESPACE=auth -e GOTRUE_SITE_URL=http://localhost:3000 -e GOTRUE_JWT_SECRET=$(cat ~/aquora-moodle/gotrue-jwt-secret) -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_DISABLE_SIGNUP=true -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_SMTP_HOST=localhost -e GOTRUE_SMTP_PORT=2500 -e GOTRUE_SMTP_ADMIN_EMAIL=noreply@hcmus.edu.vn -e GOTRUE_MAILER_OTP_EXP=3600 supabase/auth:v2.177.0
```

```bash
GOTRUE_JWT_SECRET_FILE=~/aquora-moodle/gotrue-jwt-secret node tools/lti-moodle/probes/generatelink-probe.mjs
```

SMTP trỏ vào cổng không có máy chủ: nếu GoTrue thử gửi email thì lệnh lỗi ngay, nên kết quả "ok" cũng chứng minh `generateLink` không gửi email.

## 7. Dọn

```bash
source ~/aquora-moodle/env.sh && ~/aquora-moodle/moodle-docker/bin/moodle-docker-compose down -v
```

```bash
docker rm -f aquora-gotrue-lti; docker exec aquora-e2e-pg dropdb -U postgres aquora_lti
```
