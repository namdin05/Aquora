import type { AnyQuestionForPlayer } from '@aquora/contracts';
import { correctAnswerText } from './outcome';

const labels = { true: 'Đúng', false: 'Sai' };

describe('đáp án đúng trên máy người chơi khi câu khoá (AC-58)', () => {
  it('câu một đáp án hiện chữ cái và nội dung lựa chọn', () => {
    const question: AnyQuestionForPlayer = {
      index: 0,
      text: 'Từ khoá nào khai báo hằng số trong C++?',
      options: ['const', 'final', 'static', 'let'],
    };
    expect(correctAnswerText(question, { choice: 0 }, labels)).toBe('A. const');
  });

  it('câu Đúng/Sai hiện nhãn theo ngôn ngữ', () => {
    const question: AnyQuestionForPlayer = {
      index: 1,
      type: 'TRUE_FALSE',
      text: 'Ngăn xếp hoạt động theo LIFO',
    };
    expect(correctAnswerText(question, { choice: 0 }, labels)).toBe('Đúng');
    expect(correctAnswerText(question, { choice: 1 }, labels)).toBe('Sai');
  });

  it('câu nhiều đáp án, điền, sắp xếp, ghép cặp dùng chỉ số theo thứ tự hiển thị', () => {
    expect(
      correctAnswerText(
        {
          index: 2,
          type: 'MULTIPLE_CHOICE',
          text: 'Cấu trúc tuyến tính',
          options: ['Mảng', 'Cây', 'Danh sách', 'Đồ thị'],
        },
        { choices: [0, 2] },
        labels,
      ),
    ).toBe('A. Mảng; C. Danh sách');
    expect(
      correctAnswerText(
        { index: 3, type: 'FILL_IN', text: '7 / 2 = ?', numeric: true },
        { acceptedAnswers: ['3', 'ba'] },
        labels,
      ),
    ).toBe('3 / ba');
    expect(
      correctAnswerText(
        {
          index: 4,
          type: 'ORDERING',
          text: 'Xếp theo độ phức tạp tăng dần',
          items: ['O(n)', 'O(1)', 'O(log n)'],
        },
        { order: [1, 2, 0] },
        labels,
      ),
    ).toBe('O(1) → O(log n) → O(n)');
    expect(
      correctAnswerText(
        {
          index: 5,
          type: 'MATCHING',
          text: 'Ghép cấu trúc với thao tác',
          left: ['Ngăn xếp', 'Hàng đợi'],
          right: ['FIFO', 'LIFO'],
        },
        { matches: [1, 0] },
        labels,
      ),
    ).toBe('Ngăn xếp – LIFO; Hàng đợi – FIFO');
  });
});
