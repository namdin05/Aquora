import { RequireOrgAdmin } from '@/components/Guards';

/** Thành viên, lời mời: chỉ Quản trị tổ chức (RB-43); API kiểm lại vai trò. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <RequireOrgAdmin>{children}</RequireOrgAdmin>;
}
