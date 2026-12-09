import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocale } from '@aquora/web-core/i18n';
import { AriaProvider } from './AriaProvider';
import { Menu, MenuButton, MenuItem, MenuSeparator, SubMenu } from './Menu';

function AccountMenu({
  onSettings = () => undefined,
  onLanguage = () => undefined,
}: {
  onSettings?: () => void;
  onLanguage?: (v: 'vi' | 'en') => void;
}) {
  return (
    <AriaProvider>
      <Menu trigger={<MenuButton aria-label="Tài khoản: Hà">Hà</MenuButton>}>
        <MenuItem onAction={onSettings}>Cài đặt</MenuItem>
        <MenuItem isDisabled>Đăng ký tổ chức</MenuItem>
        <SubMenu
          label="Ngôn ngữ"
          options={[
            { id: 'vi', label: 'Tiếng Việt' },
            { id: 'en', label: 'English' },
          ]}
          value="vi"
          onChange={onLanguage}
        />
        <MenuSeparator />
        <MenuItem>Trợ giúp</MenuItem>
        <MenuItem>Đăng xuất</MenuItem>
      </Menu>
    </AriaProvider>
  );
}

const focused = () => document.activeElement;

describe('Menu (React Aria)', () => {
  beforeEach(() => act(() => useLocale.setState({ locale: 'vi' })));

  it('nút mở có aria-haspopup, aria-expanded; Enter mở menu và đưa con trỏ vào mục đầu', async () => {
    const user = userEvent.setup();
    render(<AccountMenu />);
    const trigger = screen.getByRole('button', { name: 'Tài khoản: Hà' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'true');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.tab();
    expect(focused()).toBe(trigger);
    await user.keyboard('{Enter}');

    // Menu lấy tên đọc từ nút mở.
    expect(screen.getByRole('menu', { name: 'Tài khoản: Hà' })).toBeVisible();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(focused()).toBe(screen.getByRole('menuitem', { name: 'Cài đặt' }));
  });

  it('mũi tên, Home, End chuyển mục, bỏ qua mục bị khoá; gõ chữ nhảy tới mục', async () => {
    const user = userEvent.setup();
    render(<AccountMenu />);
    await user.tab();
    await user.keyboard('{Enter}');

    await user.keyboard('{ArrowDown}');
    expect(focused()).toBe(screen.getByRole('menuitem', { name: 'Ngôn ngữ' }));
    await user.keyboard('{End}');
    expect(focused()).toBe(screen.getByRole('menuitem', { name: 'Đăng xuất' }));
    await user.keyboard('{Home}');
    expect(focused()).toBe(screen.getByRole('menuitem', { name: 'Cài đặt' }));
    await user.keyboard('{ArrowUp}');
    expect(focused()).toBe(screen.getByRole('menuitem', { name: 'Đăng xuất' }));
    await user.keyboard('Tr');
    expect(focused()).toBe(screen.getByRole('menuitem', { name: 'Trợ giúp' }));
    expect(
      screen.getByRole('menuitem', { name: 'Đăng ký tổ chức' }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('Esc đóng menu và trả con trỏ về nút mở', async () => {
    const user = userEvent.setup();
    render(<AccountMenu />);
    const trigger = screen.getByRole('button', { name: 'Tài khoản: Hà' });
    await user.tab();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menu')).toBeVisible();
    await user.keyboard('{ArrowDown}');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    // React Aria trả con trỏ ở khung hình kế tiếp (requestAnimationFrame).
    await waitFor(() => expect(focused()).toBe(trigger));
  });

  it('bấm chuột mở menu, bấm lần nữa vào nút mở thì đóng', async () => {
    const user = userEvent.setup();
    render(<AccountMenu />);
    const trigger = screen.getByRole('button', { name: 'Tài khoản: Hà' });
    await user.click(trigger);
    expect(screen.getByRole('menu')).toBeVisible();
    await user.click(trigger);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Enter trên mục gọi onAction rồi đóng menu', async () => {
    const user = userEvent.setup();
    const onSettings = jest.fn();
    render(<AccountMenu onSettings={onSettings} />);
    await user.tab();
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');
    expect(onSettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('menu con: mũi tên phải mở, mục chọn một có aria-checked, mũi tên trái quay lại', async () => {
    const user = userEvent.setup();
    const onLanguage = jest.fn();
    render(<AccountMenu onLanguage={onLanguage} />);
    await user.tab();
    await user.keyboard('{Enter}{ArrowDown}{ArrowRight}');

    const sub = screen.getByRole('menu', { name: 'Ngôn ngữ' });
    expect(sub).toBeVisible();
    expect(
      screen.getByRole('menuitemradio', { name: 'Tiếng Việt' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('menuitemradio', { name: 'English' }),
    ).toHaveAttribute('aria-checked', 'false');

    await user.keyboard('{ArrowLeft}');
    expect(screen.queryByRole('menu', { name: 'Ngôn ngữ' })).toBeNull();
    expect(focused()).toBe(screen.getByRole('menuitem', { name: 'Ngôn ngữ' }));

    await user.keyboard('{ArrowRight}{ArrowDown}{Enter}');
    expect(onLanguage).toHaveBeenCalledWith('en');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('chuỗi dựng sẵn của React Aria theo ngôn ngữ đang chọn, không lọt tiếng Anh khi chọn tiếng Việt', async () => {
    const user = userEvent.setup();
    render(<AccountMenu />);
    await user.click(screen.getByRole('button', { name: 'Tài khoản: Hà' }));
    // Nút ẩn cuối bảng nổi cho trình đọc màn hình (DismissButton).
    expect(
      screen.getAllByRole('button', { name: 'Đóng', hidden: true }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryAllByRole('button', { name: 'Dismiss', hidden: true }),
    ).toHaveLength(0);

    act(() => useLocale.setState({ locale: 'en' }));
    expect(
      screen.getAllByRole('button', { name: 'Dismiss', hidden: true }).length,
    ).toBeGreaterThan(0);
  });
});
