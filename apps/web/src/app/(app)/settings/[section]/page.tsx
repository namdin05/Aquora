/** Cần đăng nhập (xem (app)/layout.tsx). `/settings` và `/account` chuyển về `/settings/account` (next.config.js). */
import { notFound } from 'next/navigation';
import { SettingsPage } from '@/screens/common/SettingsPage';
import { SETTINGS_SECTIONS, isSettingsSection } from '@/routes';

export function generateStaticParams() {
  return SETTINGS_SECTIONS.map((section) => ({ section }));
}

export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!isSettingsSection(section)) notFound();
  return <SettingsPage section={section} />;
}
