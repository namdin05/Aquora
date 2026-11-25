'use client';

import { useState } from 'react';
import type { AccountDeletionCheck, AccountExport } from '@aquora/contracts';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Button, Card, TextField } from '@/ui';

const blockerText: Record<string, string> = {
  ORG_ADMIN_WITH_MEMBERS: 'Bạn đang là quản trị viên tổ chức còn thành viên.',
  LIVE_RUNNING: 'Bạn đang có phiên live chưa kết thúc.',
  ASSIGNMENT_OPEN: 'Bạn đang có bài giao còn mở.',
  PAPER_EXAM_OPEN: 'Bạn đang có bài kiểm tra giấy chưa công bố đã có phiếu.',
};

export function AccountPrivacyControls({ email }: { email: string }) {
  const signOut = useSession((s) => s.signOut);
  const [check, setCheck] = useState<AccountDeletionCheck | null>(null);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const download = async () => {
    setBusy(true);
    setMessage('');
    try {
      const data = await api<AccountExport>('/me/export');
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = 'aquora-my-data.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setMessage(errorMessage(e, 'Chưa tải được dữ liệu.'));
    } finally {
      setBusy(false);
    }
  };
  const inspectDelete = async () => {
    setBusy(true);
    setMessage('');
    try {
      setCheck(await api<AccountDeletionCheck>('/me/deletion-check'));
    } catch (e) {
      setMessage(errorMessage(e, 'Chưa kiểm tra được điều kiện xoá.'));
    } finally {
      setBusy(false);
    }
  };
  const removeAccount = async () => {
    setBusy(true);
    setMessage('');
    try {
      await api<void>('/me', {
        method: 'DELETE',
        body: { confirmEmail: confirm },
      });
      await signOut();
    } catch (e) {
      setMessage(errorMessage(e, 'Chưa xoá được tài khoản.'));
      setCheck(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}
    >
      <h2 className="h3">Dữ liệu cá nhân</h2>
      <p className="sm muted">
        Tải bản sao JSON hoặc yêu cầu ẩn danh và xoá tài khoản. Bản ghi kết quả
        vẫn được giữ để bảo toàn báo cáo lớp.
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void download()}
        >
          Tải dữ liệu của tôi
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => void inspectDelete()}
        >
          Kiểm tra điều kiện xoá
        </Button>
      </div>
      {check && (
        <section style={{ display: 'grid', gap: 10 }}>
          <h3 className="md">
            {check.canDelete
              ? 'Có thể xoá tài khoản'
              : 'Chưa thể xoá tài khoản'}
          </h3>
          {check.blockers.map((b) => (
            <p className="sm" key={b}>
              {blockerText[b] ?? b}
            </p>
          ))}
          {check.canDelete && (
            <>
              <p className="sm">
                Xoá là thao tác không thể hoàn tác. Nhập email tài khoản để xác
                nhận.
              </p>
              <TextField
                label="Email xác nhận"
                type="email"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
              <Button
                variant="danger"
                disabled={
                  busy ||
                  confirm.toLocaleLowerCase() !== email.toLocaleLowerCase()
                }
                onClick={() => void removeAccount()}
              >
                Xoá tài khoản của tôi
              </Button>
            </>
          )}
        </section>
      )}
      {message && (
        <p role="alert" className="sm">
          {message}
        </p>
      )}
    </Card>
  );
}
