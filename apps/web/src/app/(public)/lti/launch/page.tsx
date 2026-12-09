'use client';

// Bản thử LTI 1.3 với Moodle (SCRUM-349, nhánh spike, không merge main). API chuyển tới /lti/launch#t=<vé> sau khi
// kiểm id_token; trang này đổi vé lấy tài khoản rồi mở bài. Bản thử dùng chế độ AUTH_DEV_BYPASS (X-Dev-Account-Id);
// bản thật đổi vé lấy phiên Supabase (docs/research/lti-moodle.md mục 4.4). Chưa dịch tiếng Anh vì chỉ dùng khi demo.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@aquora/web-core/router';
import {
  api,
  devBypassEnabled,
  errorMessage,
  setDevAccountId,
} from '@aquora/web-core/api';
import { useSession } from '@aquora/web-core/session';

type Redeemed = {
  accountId: string;
  path: string;
  mode: 'teacher' | 'learner';
};

// Chữ của bản thử, chưa đưa vào tệp chữ (messages) vì trang chỉ có trên nhánh spike.
const TEXT = {
  noTicket: 'Thiếu vé mở bài. Quay lại Moodle và bấm vào hoạt động lần nữa.', // i18n-ignore
  needDevBypass:
    'Bản thử LTI cần NEXT_PUBLIC_AUTH_DEV_BYPASS=true (tools/lti-moodle/README.md).', // i18n-ignore
  loadFailed: 'Không tải được tài khoản Aquora.', // i18n-ignore
  failed: 'Không mở được bài từ Moodle', // i18n-ignore
  opening: 'Đang mở bài từ Moodle…', // i18n-ignore
};

export default function LtiLaunchPage() {
  const nav = useNavigate();
  const [error, setError] = useState('');
  // Vé dùng một lần: effect chạy hai lần (React Strict Mode khi dev) cũng chỉ đổi vé một lần.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const ticket = new URLSearchParams(window.location.hash.slice(1)).get('t');
    // Bỏ vé khỏi thanh địa chỉ và lịch sử: vé chỉ dùng một lần.
    window.history.replaceState(null, '', '/lti/launch');
    if (!ticket) {
      setError(TEXT.noTicket);
      return;
    }
    if (!devBypassEnabled()) {
      setError(TEXT.needDevBypass);
      return;
    }
    (async () => {
      try {
        const r = await api<Redeemed>('/lti/tickets/redeem', {
          method: 'POST',
          body: { ticket },
          auth: false,
        });
        // Thay phiên đang có (nếu có) bằng tài khoản Moodle vừa mở.
        setDevAccountId(r.accountId);
        const session = useSession.getState();
        session.setMode(r.mode);
        const me = await session.load();
        if (!me) throw new Error(TEXT.loadFailed);
        nav(r.path, { replace: true });
      } catch (e) {
        setError(errorMessage(e));
      }
    })();
  }, [nav]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 p-6">
      <h1 className="text-lg font-semibold">
        {error ? TEXT.failed : TEXT.opening}
      </h1>
      {error && <p className="text-muted-foreground">{error}</p>}
    </main>
  );
}
