'use client';

import { Button, IllForbidden } from '@aquora/ui';
import { useT } from '@aquora/web-core/i18n';
import { useNavigate } from '@aquora/web-core/router';
import { useMe, useSession } from '@aquora/web-core/session';
import { adminHome } from '../lib/access';
import { admin } from '../messages/admin';
import { P, WEB } from '../routes';
import { CenterFrame } from './CenterFrame';

/**
 * Không có quyền ở trang quản trị: giải thích, lối sang web và đổi tài khoản; không chuyển hướng im lặng (RB-43).
 * `any`: tài khoản không quản trị gì; `org`, `platform`: thiếu đúng quyền của trang đang mở (có quyền khác thì có nút
 * về trang quản trị của mình).
 */
export function NoAccess({ kind }: { kind: 'any' | 'org' | 'platform' }) {
  const me = useMe();
  const signOut = useSession((s) => s.signOut);
  const nav = useNavigate();
  const t = useT(admin);
  const email = me?.email ?? '';
  const home = kind === 'any' ? null : adminHome(me);
  const title =
    kind === 'org'
      ? t('noAccess.orgTitle')
      : kind === 'platform'
        ? t('noAccess.platformTitle')
        : t('noAccess.title');
  const text =
    kind === 'org'
      ? t('noAccess.orgText', { email })
      : kind === 'platform'
        ? t('noAccess.platformText', { email })
        : t('noAccess.text', { email });
  return (
    <CenterFrame
      footer={
        <>
          {home && (
            <Button to={home} full>
              {t('noAccess.home')}
            </Button>
          )}
          <Button to={WEB.home} variant={home ? 'secondary' : 'primary'} full>
            {t('noAccess.toWeb')}
          </Button>
          <Button
            variant="ghost"
            full
            onClick={async () => {
              await signOut('local');
              nav(P.login(), { replace: true });
            }}
          >
            {t('noAccess.switchAccount')}
          </Button>
        </>
      }
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
          textAlign: 'center',
        }}
      >
        <IllForbidden size={140} />
        <h1 className="h3">{title}</h1>
        <p className="muted">{text}</p>
      </div>
    </CenterFrame>
  );
}
