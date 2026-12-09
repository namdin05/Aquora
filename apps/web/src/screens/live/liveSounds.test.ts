import { act, renderHook } from '@testing-library/react';
import type { SoundPlayer } from '@/lib/sound/player';
import { useHostLiveSounds } from './liveSounds';

type View = Parameters<typeof useHostLiveSounds>[1];

function fakePlayer() {
  return {
    play: jest.fn(),
    playCoalesced: jest.fn(),
    setLoop: jest.fn(),
  };
}

const base: View = {
  status: 'WAITING',
  advanceMode: 'TEACHER',
  currentIndex: null,
  questionEndsAt: null,
  clockOffset: 0,
  peopleCount: 0,
  resultsIndex: null,
  boardShown: false,
};

function setup(initial: View) {
  const player = fakePlayer();
  const hook = renderHook(
    (view: View) => useHostLiveSounds(player as unknown as SoundPlayer, view),
    { initialProps: initial },
  );
  return { player, ...hook };
}

describe('useHostLiveSounds', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('phòng chờ phát nhạc lobby, có người vào thì tiếng join (bộ phát gộp), lần đọc đầu không phát', () => {
    const { player, rerender } = setup({ ...base, peopleCount: 3 });
    expect(player.setLoop).toHaveBeenLastCalledWith('lobby');
    expect(player.playCoalesced).not.toHaveBeenCalled();
    rerender({ ...base, peopleCount: 5 });
    expect(player.playCoalesced).toHaveBeenCalledWith('join');
    rerender({ ...base, peopleCount: 4 });
    expect(player.playCoalesced).toHaveBeenCalledTimes(1);
  });

  it('giáo viên chuyển câu: tích tắc 5 giây cuối, hết giờ tắt nhạc và phát time-up rồi reveal', () => {
    const endsAt = new Date(Date.now() + 8000).toISOString();
    const offset = Date.now() - performance.now();
    const running: View = {
      ...base,
      status: 'RUNNING',
      currentIndex: 0,
      questionEndsAt: endsAt,
      clockOffset: offset,
      peopleCount: 2,
    };
    const { player, rerender } = setup(running);
    expect(player.setLoop).toHaveBeenLastCalledWith('question');

    act(() => jest.advanceTimersByTime(2900));
    expect(player.play).not.toHaveBeenCalledWith('tick');
    act(() => jest.advanceTimersByTime(5200));
    const ticks = player.play.mock.calls.filter(([name]) => name === 'tick');
    expect(ticks).toHaveLength(5);
    expect(player.play).toHaveBeenCalledWith('time-up');
    expect(player.setLoop).toHaveBeenLastCalledWith(null);

    rerender({ ...running, resultsIndex: 0 });
    expect(player.play).toHaveBeenCalledWith('reveal', { delay: 0.6 });
    rerender({ ...running, resultsIndex: 0, peopleCount: 3 });
    expect(
      player.play.mock.calls.filter(([name]) => name === 'reveal'),
    ).toHaveLength(1);
  });

  it('mở màn khi câu đã khoá (tải lại trang) thì không phát reveal', () => {
    const { player } = setup({
      ...base,
      status: 'RUNNING',
      currentIndex: 2,
      questionEndsAt: new Date(Date.now() - 1000).toISOString(),
      clockOffset: Date.now() - performance.now(),
      resultsIndex: 2,
    });
    expect(player.play).not.toHaveBeenCalled();
    expect(player.setLoop).toHaveBeenLastCalledWith(null);
  });

  it('tự chuyển câu: chỉ có nhạc, không tích tắc', () => {
    const { player } = setup({
      ...base,
      status: 'RUNNING',
      advanceMode: 'AUTO',
      questionEndsAt: new Date(Date.now() + 3000).toISOString(),
    });
    act(() => jest.advanceTimersByTime(4000));
    expect(player.setLoop).toHaveBeenLastCalledWith('question');
    expect(player.play).not.toHaveBeenCalled();
  });

  it('kết thúc lúc màn đang mở: tiếng end rồi leaderboard khi bảng hiện; mở lại phiên đã kết thúc thì im', () => {
    const { player, rerender } = setup({ ...base, status: 'RUNNING' });
    rerender({ ...base, status: 'ENDED' });
    expect(player.play).toHaveBeenCalledWith('end');
    expect(player.setLoop).toHaveBeenLastCalledWith(null);
    rerender({ ...base, status: 'ENDED', boardShown: true });
    expect(player.play).toHaveBeenCalledWith('leaderboard', { delay: 1.2 });

    const reopened = setup({ ...base, status: 'ENDED', boardShown: true });
    expect(reopened.player.play).not.toHaveBeenCalled();
  });

  it('rời màn thì tắt nhạc lặp', () => {
    const { player, unmount } = setup(base);
    unmount();
    expect(player.setLoop).toHaveBeenLastCalledWith(null);
  });
});
