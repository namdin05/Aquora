'use client';

import { Link } from '@aquora/web-core/router';
import { useIsMobile } from '../../lib/useIsMobile';
import { P } from '../../routes';
import { PublicShell } from '../../shells';
import { BrandLockup, IllClassroom } from '@aquora/ui';
import { useT } from '@aquora/web-core/i18n';
import { aShell } from '@aquora/web-core/i18n/messages/a-shell';
import { gPrivacy } from '../../lib/i18n/messages/g-privacy';
import { gHelp } from '../../lib/i18n/messages/g-help';

/**
 * Khung cho trang chung một cột (đăng ký, đăng nhập, lỗi…): mobile theo artboard 360
 * (thanh tiêu đề 52 + nội dung + hành động đáy), desktop là thẻ ở giữa `PublicShell`.
 * Đăng nhập, đăng ký (`art`) trên desktop chia đôi toàn màn: minh hoạ trái 50%, form phải 50% (C-02, C-04 web).
 */
export function Frame({
  title,
  brand,
  children,
  footer,
  center,
  width = 440,
  art,
}: {
  /** Tên trang trên thanh tiêu đề mobile (chuỗi, hoặc `Wordmark` ở trang chỉ mang tên Aquora). */
  title: React.ReactNode;
  /** Hiện khối "Aquora · Quiz cho lớp học" (trang vào tài khoản). */
  brand?: boolean;
  children: React.ReactNode;
  /** Hành động cố định ở đáy (mobile) hoặc cuối thẻ (desktop). */
  footer?: React.ReactNode;
  /** Căn giữa nội dung theo chiều dọc (trang trạng thái). */
  center?: boolean;
  width?: number;
  /**
   * Desktop: chia đôi toàn màn, không có thanh đầu trang; trái là khối minh hoạ lớp học, phải là form không bọc thẻ
   * (đăng nhập, đăng ký). Mobile bỏ qua.
   */
  art?: boolean;
}) {
  const mobile = useIsMobile();
  if (mobile) {
    return (
      <div
        className="aq m page-bg"
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <header
          style={{
            height: 52,
            flex: 'none',
            padding: '0 16px',
            display: 'flex',
            alignItems: 'center',
            background: 'var(--bg)',
          }}
        >
          <span className="sm md">{title}</span>
        </header>
        <main
          style={{
            flex: 1,
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            justifyContent: center ? 'center' : undefined,
          }}
        >
          {brand && <BrandBlock />}
          {children}
        </main>
        {footer && (
          <footer
            style={{
              padding: '12px 16px 20px',
              background: 'var(--background)',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            {footer}
          </footer>
        )}
      </div>
    );
  }
  if (art) {
    return (
      <div className="aq page-bg auth-split">
        <AuthArt />
        <div className="auth-pane">
          <main className="auth-form">
            {brand && <BrandBlock />}
            {children}
            {footer && <div className="auth-alt">{footer}</div>}
          </main>
          <AuthFoot />
        </div>
      </div>
    );
  }
  return (
    <PublicShell width={width}>
      <div
        className="card"
        style={{
          padding: 32,
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        {brand && <BrandBlock />}
        {children}
        {footer && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {footer}
          </div>
        )}
      </div>
    </PublicShell>
  );
}

/**
 * Cột trái trang đăng nhập, đăng ký: khối xanh biển cao bằng màn, đứng yên khi cột phải cuộn; lời giới thiệu ở trên,
 * lớp học có máy chiếu dồn xuống đáy. Chỉ để trang trí nên ẩn với trình đọc màn hình.
 */
function AuthArt() {
  const t = useT(aShell);
  return (
    <div className="auth-art ill-on-deep" aria-hidden="true">
      <p className="auth-art-title">{t('authArtTitle')}</p>
      <p className="auth-art-text">{t('authArtText')}</p>
      <IllClassroom size={560} />
    </div>
  );
}

/** Đáy cột phải: thay chân trang của `PublicShell` (trang này không có thanh đầu, chân trang riêng). */
function AuthFoot() {
  const tp = useT(gPrivacy);
  const th = useT(gHelp);
  return (
    <footer className="auth-foot">
      <Link to="/terms">{tp('footer.terms')}</Link>
      <Link to="/privacy">{tp('footer.privacy')}</Link>
      <Link to={P.help()}>{th('footer')}</Link>
    </footer>
  );
}

function BrandBlock() {
  const t = useT(aShell);
  return (
    <Link
      to={P.enter}
      className="auth-brand"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        padding: '8px 0',
        textDecoration: 'none',
      }}
    >
      <BrandLockup size={36} />
      <span className="sm muted">{t('tagline')}</span>
    </Link>
  );
}
