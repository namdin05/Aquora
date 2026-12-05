//@ts-check

/** Trang quản trị (apps/admin, ADR-0009); trống thì máy dev ở cổng 3001 như routes.ts. */
// Build trên Vercel mà chưa đặt biến thì dừng: bản đang chạy giữ nguyên thay vì deploy bản trỏ quản trị viên về
// localhost (màn thành viên và quản trị nền tảng đã rời web). docs/staging.md mục 1.4b.
if (process.env.VERCEL && !process.env.NEXT_PUBLIC_ADMIN_URL) {
  throw new Error(
    'Thiếu NEXT_PUBLIC_ADMIN_URL: dựng trang quản trị (docs/staging.md mục 1.4b) rồi đặt biến này cho project web.',
  );
}
const ADMIN_URL = (
  process.env.NEXT_PUBLIC_ADMIN_URL || 'http://localhost:3001'
).replace(/\/+$/, '');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Các lib dùng chung xuất mã TypeScript gốc (libs/shared/*), Next.js biên dịch cùng ứng dụng.
  transpilePackages: ['@aquora/contracts', '@aquora/web-core', '@aquora/ui'],
  // Trang Tài khoản (C-07) đã thành hộp Cài đặt (SCRUM-231), mở bằng `?settings=<mục>` trên trang vào.
  // Giữ liên kết cũ, kể cả trong email đã gửi. Chuyển hướng tạm (307), không lưu cứng trong trình duyệt.
  async redirects() {
    return [
      {
        source: '/account',
        destination: '/?settings=account',
        permanent: false,
      },
      {
        source: '/settings',
        destination: '/?settings=account',
        permanent: false,
      },
      {
        source: '/settings/:section',
        destination: '/?settings=:section',
        permanent: false,
      },
      // Quiz và Hoạt động dùng chung cho mọi tài khoản thường nên đã ra khỏi /teacher (routes.ts). Giữ liên kết cũ
      // đã lưu hay đã gửi, kể cả đường dẫn báo cáo và trang soạn của một quiz.
      {
        source: '/teacher/quizzes/:path*',
        destination: '/quizzes/:path*',
        permanent: false,
      },
      {
        source: '/teacher/activities/:path*',
        destination: '/activities/:path*',
        permanent: false,
      },
      // Thành viên tổ chức và quản trị nền tảng đã chuyển sang trang quản trị (ADR-0009). Giữ liên kết cũ đã lưu, kể
      // cả liên kết trong email và thông báo.
      {
        source: '/org/members',
        destination: `${ADMIN_URL}/org/members`,
        permanent: false,
      },
      {
        source: '/org/invite',
        destination: `${ADMIN_URL}/org/invite`,
        permanent: false,
      },
      {
        source: '/platform/:path*',
        destination: `${ADMIN_URL}/platform/:path*`,
        permanent: false,
      },
    ];
  },
};

module.exports = nextConfig;
