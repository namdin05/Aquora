'use client';

// Bản thử LTI 1.3 với Moodle (SCRUM-349, nhánh spike, không merge main). API chuyển tới /lti/launch#t=<vé> sau khi
// kiểm id_token; trang này đổi vé rồi mở bài. Staging: vé đổi được token_hash của Supabase, gọi verifyOtp để có phiên
// thật (docs/research/lti-moodle.md mục 4.4 phương án A). Máy dev không Supabase (Moodle Docker): vé đổi được id tài
// khoản cho chế độ AUTH_DEV_BYPASS. Chưa dịch tiếng Anh vì chỉ dùng khi demo.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@aquora/web-core/router';
import {
  api,
  ApiError,
  devBypassEnabled,
  errorMessage,
  setDevAccountId,
} from '@aquora/web-core/api';
import { useSession } from '@aquora/web-core/session';
import { getSupabase } from '@aquora/web-core/supabase';

type Redeemed = {
  path: string;
  mode: 'teacher' | 'learner';
  /** Staging: token_hash của generateLink, đổi lấy phiên Supabase bằng verifyOtp. */
  tokenHash?: string;
  /** Máy dev không Supabase: id tài khoản cho X-Dev-Account-Id. */
  accountId?: string;
};

// Chữ của bản thử, chưa đưa vào tệp chữ (messages) vì trang chỉ có trên nhánh spike.
const TEXT = {
  noTicket: 'Thiếu vé mở bài. Quay lại Moodle và bấm vào hoạt động lần nữa.', // i18n-ignore
  needDevBypass:
    'API trả tài khoản dev nhưng web không bật NEXT_PUBLIC_AUTH_DEV_BYPASS (tools/lti-moodle/README.md).', // i18n-ignore
  needSupabase:
    'Web chưa cấu hình Supabase (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).', // i18n-ignore
  sessionFailed:
    'Không nhận được phiên đăng nhập từ Moodle. Quay lại Moodle và mở lại hoạt động.', // i18n-ignore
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
    (async () => {
      try {
        const r = await api<Redeemed>('/lti/tickets/redeem', {
          method: 'POST',
          body: { ticket },
          auth: false,
        });
        // Thay phiên đang có (nếu có) bằng tài khoản Moodle vừa mở.
        if (r.tokenHash) {
          const sb = getSupabase();
          if (!sb) throw new Error(TEXT.needSupabase);
          setDevAccountId(null);
          const { data, error } = await sb.auth.verifyOtp({
            token_hash: r.tokenHash,
            type: 'email',
          });
          if (error || !data.session) throw new Error(TEXT.sessionFailed);
        } else if (r.accountId) {
          if (!devBypassEnabled()) throw new Error(TEXT.needDevBypass);
          setDevAccountId(r.accountId);
        } else throw new Error(TEXT.sessionFailed);
        const session = useSession.getState();
        session.setMode(r.mode);
        const me = await session.load();
        if (!me) throw new Error(TEXT.loadFailed);
        nav(r.path, { replace: true });
      } catch (e) {
        // Lỗi API: câu của máy chủ; lỗi của trang (Error thường): câu trong TEXT.
        setError(
          e instanceof ApiError
            ? errorMessage(e)
            : errorMessage(e, (e as Error).message),
        );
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
