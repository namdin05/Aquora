/**
 * Đường dẫn của trang quản trị (ADR-0009). Mọi liên kết trong app đi qua đây; mã màn hình theo docs/design/02 §4.
 */
export const P = {
  home: '/', // Chọn trang theo quyền: thành viên tổ chức hoặc hàng chờ duyệt
  login: (returnTo?: string) =>
    returnTo ? `/login?returnTo=${encodeURIComponent(returnTo)}` : '/login',
  // Quản trị tổ chức (RB-43)
  orgMembers: '/org/members', // A-02
  orgInvite: '/org/invite', // A-03
  // Quản trị nền tảng (RB-98)
  platform: '/platform', // hàng chờ duyệt, báo cáo (F52)
  platformQuiz: (id: string) => `/platform/quizzes/${id}`, // xem, quyết định một quiz
  platformAudit: '/platform/audit', // nhật ký thao tác (RB-69)
} as const;

/** Địa chỉ web người học, giảng viên (apps/web). Máy dev chạy web ở cổng 3000. */
export const WEB_URL = (
  process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3000'
).replace(/\/+$/, '');

/** Trang của apps/web mà trang quản trị dẫn sang (quên mật khẩu, điều khoản, đăng ký tổ chức…). */
export const WEB = {
  home: `${WEB_URL}/`,
  forgot: `${WEB_URL}/forgot-password`,
  register: `${WEB_URL}/register`,
  orgCreate: `${WEB_URL}/org/new`,
  terms: `${WEB_URL}/terms`,
  privacy: `${WEB_URL}/privacy`,
  help: `${WEB_URL}/help`,
} as const;
