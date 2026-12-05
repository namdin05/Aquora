import type { OrgRole } from '@aquora/contracts';
import { localeTag, tr } from '@aquora/web-core/i18n';
import { cAdmin } from '../../lib/i18n/messages/c-admin';

/** Nhãn vai trò trong tổ chức (RB-31), dịch lúc vẽ theo ngôn ngữ đang chọn. */
export const orgRoleLabel = (role: OrgRole) => tr(cAdmin, `role.${role}`);

export const fmtDate = (iso: string | number) =>
  new Date(iso).toLocaleDateString(localeTag());
