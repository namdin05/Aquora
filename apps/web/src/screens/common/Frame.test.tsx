import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { tr } from '@aquora/web-core/i18n';
import { aShell } from '@aquora/web-core/i18n/messages/a-shell';
import { gHelp } from '../../lib/i18n/messages/g-help';
import { gPrivacy } from '../../lib/i18n/messages/g-privacy';
import { P } from '../../routes';
import { Frame, keepAuthArt } from './Frame';

let mobile = false;

jest.mock('@aquora/web-core/router', () => ({
  Link: ({
    to,
    children,
    className,
  }: {
    to: string;
    children: ReactNode;
    className?: string;
  }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

jest.mock('../../lib/useIsMobile', () => ({ useIsMobile: () => mobile }));

// PublicShell thật đọc phiên và dựng thanh đầu trang; ở đây chỉ cần biết trang có nằm trong nó hay không.
jest.mock('../../shells', () => ({
  PublicShell: ({ children }: { children: ReactNode }) => (
    <div data-testid="public-shell">
      <header>thanh đầu trang</header>
      {children}
    </div>
  ),
}));

function renderAuth(art: boolean) {
  return render(
    <Frame
      art={art}
      brand
      title="Đăng nhập"
      footer={<a href="/register">Đăng ký</a>}
    >
      <h1>Đăng nhập</h1>
    </Frame>,
  );
}

beforeEach(() => {
  mobile = false;
});

describe('Frame: đăng nhập, đăng ký trên desktop chia đôi toàn màn', () => {
  it('không bọc trong PublicShell, không có thẻ quanh form', () => {
    const { container } = renderAuth(true);
    expect(screen.queryByTestId('public-shell')).not.toBeInTheDocument();
    expect(screen.queryByText('thanh đầu trang')).not.toBeInTheDocument();
    expect(container.querySelector('.card')).toBeNull();
    expect(container.querySelector('.auth-split')).not.toBeNull();
  });

  it('cột phải: logo về Trang vào, form, liên kết sang trang kia nằm trong main', () => {
    renderAuth(true);
    const main = screen.getByRole('main');
    const links = within(main).getAllByRole('link');
    expect(links[0]).toHaveAttribute('href', P.enter);
    expect(links[0]).toHaveTextContent(tr(aShell, 'tagline'));
    expect(
      within(main).getByRole('heading', { level: 1, name: 'Đăng nhập' }),
    ).toBeInTheDocument();
    expect(within(main).getByRole('link', { name: 'Đăng ký' })).toHaveAttribute(
      'href',
      '/register',
    );
  });

  it('đáy cột phải có Điều khoản, Quyền riêng tư, Trợ giúp', () => {
    renderAuth(true);
    const foot = screen.getByRole('contentinfo');
    expect(
      within(foot)
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      [tr(gPrivacy, 'footer.terms'), '/terms'],
      [tr(gPrivacy, 'footer.privacy'), '/privacy'],
      [tr(gHelp, 'footer'), P.help()],
    ]);
  });

  it('cột trái chỉ để trang trí: ẩn với trình đọc màn hình', () => {
    const { container } = renderAuth(true);
    const art = container.querySelector('.auth-art');
    expect(art).toHaveAttribute('aria-hidden', 'true');
    expect(art).toHaveTextContent(tr(aShell, 'authArtTitle'));
  });
});

describe('Frame: các khung khác giữ nguyên', () => {
  it('desktop không có art: thẻ giữa PublicShell', () => {
    const { container } = renderAuth(false);
    expect(screen.getByTestId('public-shell')).toBeInTheDocument();
    expect(container.querySelector('.card')).not.toBeNull();
    expect(container.querySelector('.auth-split')).toBeNull();
  });

  it('mobile có art: khung mobile, không có minh hoạ', () => {
    mobile = true;
    const { container } = renderAuth(true);
    expect(container.querySelector('.aq.m')).not.toBeNull();
    expect(container.querySelector('.auth-split')).toBeNull();
    expect(container.querySelector('.auth-art')).toBeNull();
    expect(screen.queryByTestId('public-shell')).not.toBeInTheDocument();
  });
});

describe('Frame: chuyển động vào trang đăng nhập, đăng ký', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('desktop: chạy khi vào trang, bỏ sau một giây để re-render không chạy lại', () => {
    const { container } = renderAuth(true);
    const root = container.querySelector('.auth-split');
    expect(root).toHaveClass('auth-in');
    expect(screen.getByRole('main')).toHaveClass('auth-seq');
    act(() => jest.advanceTimersByTime(1000));
    expect(root).not.toHaveClass('auth-in');
  });

  it('mobile: chỉ phần nội dung giữa đầu trang và thanh đáy chạy', () => {
    mobile = true;
    const { container } = renderAuth(true);
    expect(container.querySelector('.aq.m')).toHaveClass('auth-in');
    expect(screen.getByRole('main')).toHaveClass('auth-seq');
  });

  it('trang không có art (lỗi, quên mật khẩu…) không có chuyển động', () => {
    const { container } = renderAuth(false);
    expect(container.querySelector('.auth-in')).toBeNull();
    expect(container.querySelector('.auth-seq')).toBeNull();
  });

  /** Bấm một liên kết có gắn `keepAuthArt` (như liên kết cuối form đăng nhập, đăng ký). */
  function clickSwitch(init?: MouseEventInit) {
    const { unmount } = render(
      <a href="/register" onClick={keepAuthArt}>
        Đăng ký
      </a>,
    );
    fireEvent.click(screen.getByText('Đăng ký'), init);
    unmount();
  }
  const art = (c: HTMLElement) => c.querySelector('.auth-art');

  it('đổi qua lại đăng nhập ↔ đăng ký: khối xanh đứng yên, form vẫn chạy lại', () => {
    clickSwitch();
    const { container, unmount } = renderAuth(true);
    expect(art(container)).toHaveClass('auth-art-still');
    expect(container.querySelector('.auth-split')).toHaveClass('auth-in');
    unmount();

    // Cờ chỉ dùng một lần: vào trang lần sau (từ chỗ khác) khối xanh lại buông xuống.
    const again = renderAuth(true);
    expect(art(again.container)).not.toHaveClass('auth-art-still');
  });

  it('bấm kèm phím bổ trợ (mở tab mới) hoặc quá 3 giây thì khối xanh vẫn buông xuống', () => {
    clickSwitch({ metaKey: true });
    const first = renderAuth(true);
    expect(art(first.container)).not.toHaveClass('auth-art-still');
    first.unmount();

    clickSwitch();
    act(() => jest.advanceTimersByTime(3000));
    const late = renderAuth(true);
    expect(art(late.container)).not.toHaveClass('auth-art-still');
  });
});
