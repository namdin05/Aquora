import type { AnyQuestionForPlayer, CorrectAnswer } from '@aquora/contracts';

const letter = (index: number) => String.fromCharCode(65 + index);

/** Đáp án đúng viết bằng chữ trên màn người chơi: chỉ số trong CorrectAnswer theo thứ tự hiển thị (như AttemptResult). */
export function correctAnswerText(
  question: AnyQuestionForPlayer,
  answer: CorrectAnswer,
  labels: { true: string; false: string },
): string {
  const option = (index: number) => {
    const options = 'options' in question ? question.options : [];
    return [letter(index), options[index]].filter(Boolean).join('. ');
  };
  if ('choice' in answer)
    return question.type === 'TRUE_FALSE'
      ? answer.choice === 0
        ? labels.true
        : labels.false
      : option(answer.choice);
  if ('choices' in answer) return answer.choices.map(option).join('; ');
  if ('acceptedAnswers' in answer) return answer.acceptedAnswers.join(' / ');
  if ('order' in answer && question.type === 'ORDERING')
    return answer.order.map((index) => question.items[index]).join(' → ');
  if ('matches' in answer && question.type === 'MATCHING')
    return question.left
      .map((left, i) => {
        const right = answer.matches[i];
        return `${left} – ${right === undefined ? '' : question.right[right]}`;
      })
      .join('; ');
  return '';
}
