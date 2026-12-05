# @aquora/admin

Trang quản trị của Aquora, tách khỏi `apps/web` (SCRUM-277). Next.js App Router như web, chỉ là lớp giao diện: mọi quy tắc và kiểm tra quyền nằm ở API NestJS, trang này không có Route Handlers hay Server Actions và không đọc ghi database.

Hai nhóm người dùng:

| Vai trò           | Cần có                                 | Trang                                                                                                |
| ----------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Quản trị tổ chức  | vai trò Quản trị ở một tổ chức (`/me`) | `/org/members` thành viên, `/org/invite` mở sẵn hộp mời                                              |
| Quản trị nền tảng | cờ quản trị nền tảng (`/me`)           | `/platform` hàng chờ duyệt và báo cáo (F52), `/platform/quizzes/[quizId]`, `/platform/audit` (RB-69) |

Tài khoản thường (Giảng viên, Người học) đăng nhập được nhưng thấy trang giải thích kèm lối sang web, không bị chuyển hướng im lặng. Đăng ký tổ chức (`/org/new`), nhận lời mời, kích hoạt tài khoản vẫn ở web vì người làm chưa phải quản trị viên.

```bash
pnpm nx dev @aquora/admin        # http://localhost:3001
pnpm nx build @aquora/admin
pnpm nx typecheck @aquora/admin
pnpm nx lint @aquora/admin
pnpm nx test @aquora/admin
pnpm nx run @aquora/admin:check-i18n
```

## Chạy trên máy

1. `cp apps/admin/.env.example apps/admin/.env.local`, điền cùng giá trị API và Supabase như `apps/web/.env.local`.
2. API phải cho phép địa chỉ này: `WEB_ORIGIN=http://localhost:3000,http://localhost:3001` trong `apps/api/.env` (địa chỉ đầu là web, dùng cho liên kết trong email).
3. Web chuyển các đường dẫn cũ `/org/members`, `/org/invite`, `/platform/...` sang `NEXT_PUBLIC_ADMIN_URL` (mặc định `http://localhost:3001`).

Phiên Supabase lưu theo địa chỉ (origin), nên đã đăng nhập ở web vẫn phải đăng nhập lại ở đây. Chế độ dev không có Supabase (`NEXT_PUBLIC_AUTH_DEV_BYPASS=true`) hiện ba tài khoản mẫu: quản trị nền tảng, quản trị tổ chức HCMUS và một giảng viên để thử trang không có quyền.

## Cấu trúc

```
src/
  app/
    login/            đăng nhập (email, mật khẩu, CAPTCHA); quên mật khẩu và đăng ký sang web
    (admin)/          layout bọc RequireAuth và RequireAnyAdmin; page.tsx về trang đầu theo quyền
      org/            layout bọc RequireOrgAdmin: members/, invite/
      platform/       layout bọc RequirePlatformAdmin: trang chính, audit/, quizzes/[quizId]/
  components/         AdminShell (thanh bên Tổ chức, Nền tảng), Guards, NoAccess, CenterFrame, Providers
  lib/access.ts       isOrgAdmin, isPlatformAdmin, adminHome
  messages/           chữ riêng của trang quản trị (vi, en)
  screens/            Login, org/ (Members, InviteDialog), platform/ (hàng chờ, xem quiz, nhật ký)
  routes.ts           đường dẫn trong trang (P) và liên kết sang web (WEB, NEXT_PUBLIC_WEB_URL)
  styles/globals.css  Tailwind và @aquora/ui/styles/base.css
```

Thành phần giao diện lấy từ `@aquora/ui`, gọi API, phiên, i18n, điều hướng lấy từ `@aquora/web-core`, giống web. Quy tắc viết màn hình (trạng thái rỗng, tải, lỗi; không viết chữ cứng; điều hướng qua `@aquora/web-core/router`) như `apps/web/README.md`.

## Deploy

Project Vercel riêng, **Root Directory** `apps/admin`: staging theo `docs/staging.md` mục 1.4b, production theo `docs/production.md` mục 1.4b. Sau khi có địa chỉ, thêm vào `WEB_ORIGIN` của API, đặt `NEXT_PUBLIC_ADMIN_URL` ở project web, thêm Redirect URLs trên Supabase và hostname trên widget Turnstile.
