import type { MeResponse } from '@aquora/contracts';
import { P } from '../routes';

/** Tài khoản là Quản trị ở ít nhất một tổ chức (RB-43). Chỉ để chọn màn hiện; quyền thật do API kiểm. */
export const isOrgAdmin = (me: MeResponse | null | undefined) =>
  !!me && me.memberships.some((m) => m.role === 'ADMIN');

/** Tài khoản có cờ quản trị nền tảng (RB-98). Chỉ để chọn màn hiện; quyền thật do API kiểm. */
export const isPlatformAdmin = (me: MeResponse | null | undefined) =>
  !!me?.isPlatformAdmin;

/** Trang đầu theo quyền: ưu tiên thành viên tổ chức, không thì hàng chờ duyệt; không có quyền nào thì null. */
export function adminHome(me: MeResponse | null | undefined): string | null {
  if (isOrgAdmin(me)) return P.orgMembers;
  if (isPlatformAdmin(me)) return P.platform;
  return null;
}
