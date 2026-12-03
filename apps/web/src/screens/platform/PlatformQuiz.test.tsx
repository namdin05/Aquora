import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PlatformQuizView } from '@aquora/contracts';
import { tr } from '../../lib/i18n';
import { platform } from '../../lib/i18n/messages/platform';
import { report } from '../../lib/i18n/messages/report';
import PlatformQuiz from './PlatformQuiz';

const quizFn = jest.fn();

jest.mock('@/lib/router', () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => jest.fn(),
  useParams: () => ({ quizId: 'quiz-csc10001' }),
}));

jest.mock('./api', () => ({
  platformApi: {
    quiz: (...a: unknown[]) => quizFn(...a),
    approve: jest.fn(),
    reject: jest.fn(),
    hide: jest.fn(),
    unhide: jest.fn(),
    dismissReports: jest.fn(),
  },
}));

// Khung trang cần phiên đăng nhập và thanh bên; test chỉ cần nội dung bên trong.
jest.mock('../../shells', () => ({
  TeacherShell: ({
    children,
    actions,
  }: {
    children: ReactNode;
    actions?: ReactNode;
  }) => (
    <main>
      {actions}
      {children}
    </main>
  ),
}));

const at = '2026-12-03T01:00:00.000Z';

function quiz(over: Partial<PlatformQuizView> = {}): PlatformQuizView {
  return {
    id: 'quiz-csc10001',
    title: 'CSC10001 Nhập môn lập trình',
    description: '',
    ownerName: 'Nguyễn Thu Hà',
    visibility: 'PUBLIC',
    hiddenAt: null,
    version: 1,
    publishedAt: at,
    questions: [],
    moderations: [],
    reports: [],
    ...over,
  };
}

const pendingMakePublic = {
  id: 'mod-1',
  trigger: 'MAKE_PUBLIC' as const,
  verdict: 'SUSPICIOUS' as const,
  categories: [],
  aiReason: '',
  aiModel: null,
  checkedAt: at,
  status: 'PENDING' as const,
  decidedByName: null,
  decidedAt: null,
  decisionReason: null,
};

const btn = (key: Parameters<typeof tr<typeof platform.vi>>[1]) =>
  screen.queryByRole('button', { name: tr(platform, key) });

beforeEach(() => jest.clearAllMocks());

describe('PlatformQuiz: hộp lý do', () => {
  const reportedHint = tr(report, 'intro');

  it('hộp Từ chối không ghi câu "Chủ quiz không biết ai báo cáo"', async () => {
    const user = userEvent.setup();
    quizFn.mockResolvedValue(
      quiz({ visibility: 'PENDING_REVIEW', moderations: [pendingMakePublic] }),
    );
    render(<PlatformQuiz />);

    await user.click(
      await screen.findByRole('button', {
        name: tr(platform, 'action.reject'),
      }),
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(tr(platform, 'dialog.rejectHint'));
    expect(dialog).not.toHaveTextContent(/không biết ai báo cáo/);
    expect(reportedHint).toMatch(/không biết ai báo cáo/);
  });

  it('hộp Ẩn không ghi câu "Chủ quiz không biết ai báo cáo"', async () => {
    const user = userEvent.setup();
    quizFn.mockResolvedValue(quiz());
    render(<PlatformQuiz />);

    await user.click(
      await screen.findByRole('button', { name: tr(platform, 'action.hide') }),
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(tr(platform, 'dialog.hideHint'));
    expect(dialog).not.toHaveTextContent(/không biết ai báo cáo/);
  });
});

describe('PlatformQuiz: nút Ẩn khỏi trang công khai', () => {
  it('quiz công khai thì có nút Ẩn', async () => {
    quizFn.mockResolvedValue(quiz());
    render(<PlatformQuiz />);
    expect(
      await screen.findByRole('button', { name: tr(platform, 'action.hide') }),
    ).toBeInTheDocument();
  });

  it('quiz đã về Riêng tư (bị từ chối) thì không còn nút Ẩn', async () => {
    quizFn.mockResolvedValue(
      quiz({
        visibility: 'PRIVATE',
        moderations: [
          {
            ...pendingMakePublic,
            status: 'REJECTED',
            decidedByName: 'Văn Hạnh',
            decidedAt: at,
            decisionReason: 'Nội dung thử nghiệm',
          },
        ],
      }),
    );
    render(<PlatformQuiz />);
    await screen.findByText(tr(platform, 'visibility.PRIVATE'));
    expect(btn('action.hide')).not.toBeInTheDocument();
  });

  it('quiz đang chờ duyệt lần đầu (chưa công khai) thì không có nút Ẩn', async () => {
    quizFn.mockResolvedValue(
      quiz({ visibility: 'PENDING_REVIEW', moderations: [pendingMakePublic] }),
    );
    render(<PlatformQuiz />);
    await screen.findByRole('button', { name: tr(platform, 'action.reject') });
    expect(btn('action.hide')).not.toBeInTheDocument();
  });

  it('quiz đã ẩn thì vẫn có nút Bỏ ẩn', async () => {
    quizFn.mockResolvedValue(quiz({ visibility: 'PRIVATE', hiddenAt: at }));
    render(<PlatformQuiz />);
    expect(
      await screen.findByRole('button', {
        name: tr(platform, 'action.unhide'),
      }),
    ).toBeInTheDocument();
  });
});

describe('PlatformQuiz: Lịch sử kiểm duyệt', () => {
  const history = async () =>
    (await screen.findByRole('heading', { name: tr(platform, 'quiz.history') }))
      .parentElement as HTMLElement;

  it('quiz đã ẩn thì Lịch sử có dòng ẩn, xếp theo thời gian với các lần kiểm', async () => {
    quizFn.mockResolvedValue(
      quiz({
        visibility: 'PRIVATE',
        hiddenAt: '2026-12-03T02:00:00.000Z',
        moderations: [
          {
            ...pendingMakePublic,
            status: 'APPROVED',
            decidedByName: 'Văn Hạnh',
            decidedAt: at,
          },
        ],
      }),
    );
    render(<PlatformQuiz />);
    const card = await history();
    expect(
      within(card).queryByText(tr(platform, 'quiz.historyEmpty')),
    ).toBeNull();
    const rows = within(card).getAllByTestId('history-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(tr(platform, 'quiz.historyHidden'));
    expect(rows[1]).toHaveTextContent(tr(platform, 'status.APPROVED'));
  });

  it('quiz đã ẩn mà chưa có lần kiểm nào vẫn có dòng ẩn', async () => {
    quizFn.mockResolvedValue(quiz({ visibility: 'PRIVATE', hiddenAt: at }));
    render(<PlatformQuiz />);
    const card = await history();
    expect(within(card).getByTestId('history-row')).toHaveTextContent(
      tr(platform, 'quiz.historyHidden'),
    );
  });

  it('quiz chưa ẩn thì không có dòng ẩn', async () => {
    quizFn.mockResolvedValue(quiz());
    render(<PlatformQuiz />);
    const card = await history();
    expect(
      within(card).getByText(tr(platform, 'quiz.historyEmpty')),
    ).toBeInTheDocument();
  });
});
