'use client';

import { useEffect, useRef, useState } from 'react';
import type { LiveAdvanceMode, LiveSessionStatus } from '@aquora/contracts';
import type { SoundName, SoundPlayer } from '@/lib/sound/player';

/** Tiếng màn chiếu cần, tải lười khi mở màn chủ phiên. */
export const HOST_SOUNDS: readonly SoundName[] = [
  'lobby',
  'question',
  'tick',
  'join',
  'time-up',
  'reveal',
  'leaderboard',
  'end',
];

/** Tiếng máy người học cần: chỉ tiếng ngắn, không nhạc nền. */
export const PLAYER_SOUNDS: readonly SoundName[] = ['tap', 'correct', 'wrong'];

/** Số giây cuối có tiếng tích tắc. */
export const TICK_SECONDS = 5;

/** Số giây còn lại tới `endsAt` theo giờ máy chủ (đã trừ độ lệch đồng hồ); 0 khi không có hạn hoặc đã hết. */
export function secondsUntil(
  endsAt: string | null | undefined,
  clockOffset: number,
): number {
  if (!endsAt) return 0;
  return Math.max(
    0,
    Math.ceil((Date.parse(endsAt) - performance.now() - clockOffset) / 1000),
  );
}

/**
 * Âm thanh màn chiếu theo trạng thái phiên (SCRUM-344). Chỉ phát tiếng cho thay đổi xảy ra khi màn đang mở: tải lại
 * trang giữa phiên không phát lại tiếng người vào, hết giờ hay kết thúc.
 * - Phòng chờ: nhạc `lobby` lặp; có người vào thì tiếng `join`, gộp khi nhiều người vào liền.
 * - Đang trả lời: nhạc `question` lặp. Giáo viên chuyển câu: tích tắc 5 giây cuối, hết giờ thì tắt nhạc và phát
 *   `time-up`, có thống kê câu vừa khoá thì `reveal`. Tự chuyển câu: mỗi người một nhịp nên chỉ có nhạc.
 * - Kết thúc: `end`, rồi `leaderboard` khi bảng xếp hạng hiện ra.
 */
export function useHostLiveSounds(
  player: SoundPlayer,
  view: {
    status: LiveSessionStatus | undefined;
    advanceMode: LiveAdvanceMode | undefined;
    currentIndex: number | null | undefined;
    questionEndsAt: string | null | undefined;
    clockOffset: number;
    peopleCount: number;
    /** Câu đang có thống kê trên màn chiếu; null khi chưa có. */
    resultsIndex: number | null;
    /** Bảng xếp hạng cuối phiên đang hiện. */
    boardShown: boolean;
  },
) {
  const {
    status,
    advanceMode,
    currentIndex,
    questionEndsAt,
    clockOffset,
    peopleCount,
    resultsIndex,
    boardShown,
  } = view;
  const teacherPaced = status === 'RUNNING' && advanceMode === 'TEACHER';

  // Câu đang mở (còn giờ) ở chế độ giáo viên chuyển câu; hết giờ thì tắt nhạc trả lời.
  const [questionOpen, setQuestionOpen] = useState(false);
  /** Câu vừa hết giờ khi màn đang mở: chỉ câu này mới có tiếng công bố đáp án. */
  const timedOutIndex = useRef<number | null>(null);
  useEffect(() => {
    if (!teacherPaced || !questionEndsAt) {
      setQuestionOpen(false);
      return;
    }
    let last = secondsUntil(questionEndsAt, clockOffset);
    setQuestionOpen(last > 0);
    const index = currentIndex ?? null;
    const clock = setInterval(() => {
      const seconds = secondsUntil(questionEndsAt, clockOffset);
      if (seconds === last) return;
      if (seconds > 0 && seconds <= TICK_SECONDS) player.play('tick');
      if (seconds === 0 && last > 0) {
        timedOutIndex.current = index;
        setQuestionOpen(false);
        player.play('time-up');
      }
      last = seconds;
    }, 200);
    return () => clearInterval(clock);
  }, [teacherPaced, questionEndsAt, clockOffset, currentIndex, player]);

  // Nhạc lặp theo trạng thái.
  const loop =
    status === 'WAITING'
      ? 'lobby'
      : status === 'RUNNING' && (advanceMode === 'AUTO' || questionOpen)
        ? 'question'
        : null;
  useEffect(() => {
    player.setLoop(loop);
  }, [player, loop]);
  useEffect(() => () => player.setLoop(null), [player]);

  // Người vào phòng: so với lần đọc trước, chỉ khi phòng đang chờ.
  const lastCount = useRef<number | null>(null);
  useEffect(() => {
    if (status === undefined) return;
    const previous = lastCount.current;
    lastCount.current = peopleCount;
    if (status === 'WAITING' && previous !== null && peopleCount > previous)
      player.playCoalesced('join');
  }, [status, peopleCount, player]);

  // Công bố đáp án: thống kê của câu vừa hết giờ hiện ra; chờ tiếng hết giờ ngân xong.
  const revealed = useRef<number | null>(null);
  useEffect(() => {
    if (
      !teacherPaced ||
      resultsIndex === null ||
      resultsIndex !== timedOutIndex.current ||
      revealed.current === resultsIndex
    )
      return;
    revealed.current = resultsIndex;
    player.play('reveal', { delay: 0.6 });
  }, [teacherPaced, resultsIndex, player]);

  // Kết thúc phiên rồi bảng xếp hạng, chỉ khi phiên kết thúc lúc màn đang mở.
  const lastStatus = useRef<LiveSessionStatus | undefined>(undefined);
  const endedHere = useRef(false);
  useEffect(() => {
    const previous = lastStatus.current;
    lastStatus.current = status;
    if (status === 'ENDED' && previous !== undefined && previous !== 'ENDED') {
      endedHere.current = true;
      player.play('end');
    }
  }, [status, player]);
  const boardPlayed = useRef(false);
  useEffect(() => {
    if (!boardShown || !endedHere.current || boardPlayed.current) return;
    boardPlayed.current = true;
    player.play('leaderboard', { delay: 1.2 });
  }, [boardShown, player]);
}
