import { RequirePlatformAdmin } from '@/components/Guards';

/** Quản trị nền tảng (RB-98): chỉ tài khoản có cờ; API chặn người không có cờ. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <RequirePlatformAdmin>{children}</RequirePlatformAdmin>;
}
