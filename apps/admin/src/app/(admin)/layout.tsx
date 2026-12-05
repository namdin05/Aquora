import { RequireAnyAdmin, RequireAuth } from '@/components/Guards';

/** Mọi màn quản trị: cần đăng nhập và là Quản trị tổ chức hoặc Quản trị nền tảng. */
export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RequireAuth>
      <RequireAnyAdmin>{children}</RequireAnyAdmin>
    </RequireAuth>
  );
}
