import { randomUUID } from 'node:crypto';
import { ACCOUNTS, CLASSES, QUIZZES } from '../support/data';
import { hasDatabase, withDb } from '../support/db';
import { anon, as, expectStatus, participant } from '../support/http';

const describeDb = hasDatabase() ? describe : describe.skip;

describeDb('Live lớp: PIN, quyền thành viên và kết nối lại', () => {
  it('biểu mẫu ba trường chặn câu trả lời sai qua HTTP và nhận câu trả lời hợp lệ', async () => {
    const form = {
      fields: [
        {
          id: 'mssv',
          type: 'NUMBER',
          label: 'MSSV',
          required: true,
          minLength: 8,
          maxLength: 8,
          identifier: true,
        },
        {
          id: 'name',
          type: 'LETTERS',
          label: 'Họ tên',
          required: true,
          displayName: true,
        },
        { id: 'email', type: 'EMAIL', label: 'Email', required: true },
      ],
    };
    const created = await as('ha').post('/live-sessions', {
      quizId: QUIZZES.cppPrivate,
      kind: 'CLASS',
      classId: CLASSES.haClass,
      advanceMode: 'TEACHER',
      questionDuration: 120,
      form,
    });
    if (!expectStatus(created, [201], 'tạo live lớp với biểu mẫu ba trường'))
      return;
    const url = `/live-sessions/${created.data.id}/participants`;
    const lookup = await anon().get(`/live-rooms/${created.data.pin}`);
    if (!expectStatus(lookup, [200], 'đọc biểu mẫu ba trường qua PIN')) return;
    expect(lookup.data.form).toEqual(form);

    for (const [answers, field] of [
      [
        {
          mssv: '12A45678',
          name: 'Trần Minh',
          email: 'minh.tran@hcmus.edu.vn',
        },
        'mssv',
      ],
      [
        { mssv: '00123456', name: 'Minh 2', email: 'minh.tran@hcmus.edu.vn' },
        'name',
      ],
      [{ mssv: '00123456', name: 'Trần Minh', email: 'sai-email' }, 'email'],
    ] as const) {
      const rejected = await as('minh').post(url, { formAnswers: answers });
      if (
        !expectStatus(rejected, [400], `chặn ${field} sai định dạng qua HTTP`)
      )
        return;
      expect(rejected.data.code).toBe('VALIDATION_FAILED');
    }

    const formAnswers = {
      mssv: '00123456',
      name: 'Trần Minh',
      email: 'minh.tran@hcmus.edu.vn',
    };
    const joined = await as('minh').post(url, { formAnswers });
    if (!expectStatus(joined, [201], 'nhận biểu mẫu ba trường hợp lệ')) return;
    expect(joined.data.participant.name).toBe('Trần Minh');
    const participants = await as('ha').get(url);
    if (
      !expectStatus(participants, [200], 'giáo viên đọc câu trả lời biểu mẫu')
    )
      return;
    expect(participants.data).toEqual(
      expect.arrayContaining([expect.objectContaining({ formAnswers })]),
    );
  });

  it('F19: chạy đủ dạng câu, thống kê, duyệt câu mở và giữ điểm khi nối lại', async () => {
    const quizId = randomUUID();
    const rows = [
      [
        'MULTIPLE_CHOICE',
        ['Mảng', 'Cây', 'Danh sách', 'Đồ thị'],
        null,
        { correctIndexes: [0, 2] },
      ],
      ['TRUE_FALSE', [], null, { correct: true }],
      [
        'FILL_IN',
        [],
        null,
        {
          acceptedAnswers: ['CSC10004'],
          caseSensitive: false,
          ignoreDiacritics: false,
          ignoreWhitespace: false,
          numeric: false,
        },
      ],
      ['ORDERING', ['Một', 'Hai', 'Ba'], null, {}],
      ['MATCHING', ['Mảng', 'Cây'], null, { rights: ['Array', 'Tree'] }],
      ['POLL', ['CSC10004', 'CSC10007'], null, null],
      ['OPEN_ENDED', [], null, { maxLength: 200 }],
    ] as const;
    await withDb(async (db) => {
      await db.query(
        `INSERT INTO quizzes(id,owner_id,title,status,visibility,published_at) VALUES($1,$2,'CSC10004 · Các dạng câu hỏi','PUBLISHED','PRIVATE',now())`,
        [quizId, ACCOUNTS.ha],
      );
      for (const [index, row] of rows.entries())
        await db.query(
          `INSERT INTO questions(id,quiz_id,position,type,text,options,correct_index,details) VALUES($1,$2,$3,$4::"QuestionType",$5,$6,$7,$8::jsonb)`,
          [
            randomUUID(),
            quizId,
            index,
            row[0],
            `CSC10004 · Câu ${index + 1}`,
            [...row[1]],
            row[2],
            JSON.stringify(row[3]),
          ],
        );
    });
    const created = await as('ha').post('/live-sessions', {
      quizId,
      kind: 'OPEN',
      questionDuration: 120,
    });
    expect(created.status).toBe(201);
    const base = `/live-sessions/${created.data.id}`;
    const joined = await anon().post(`${base}/participants`, {
      name: 'Nguyễn Văn An',
    });
    expect(joined.status).toBe(201);
    expect((await as('ha').post(`${base}/start`)).status).toBe(200);
    const player = participant(joined.data.participantToken);
    for (let index = 0; index < rows.length; index++) {
      const state = await player.get(`${base}/participants/me`);
      expect(state.status).toBe(200);
      const question = state.data.question;
      expect(question.type).toBe(rows[index][0]);
      expect(question).not.toHaveProperty('correctIndexes');
      expect(question).not.toHaveProperty('acceptedAnswers');
      expect(question).not.toHaveProperty('rightOrder');
      const response =
        index === 0
          ? { choices: [0, 2] }
          : index === 1
            ? { choice: 0 }
            : index === 2
              ? { text: 'csc10004' }
              : index === 3
                ? {
                    order: ['Một', 'Hai', 'Ba'].map((item) =>
                      question.items.indexOf(item),
                    ),
                  }
                : index === 4
                  ? {
                      matches: ['Array', 'Tree'].map((item) =>
                        question.right.indexOf(item),
                      ),
                    }
                  : index === 5
                    ? { choice: 1 }
                    : { text: 'Cần thêm ví dụ CSC10004' };
      const accepted = await player.put(
        `${base}/participants/me/answers/${index}`,
        { response },
      );
      expect(accepted.status).toBe(200);
      expect(accepted.data.outcome).toBe('ACCEPTED');
      const retry = await player.put(
        `${base}/participants/me/answers/${index}`,
        { response },
      );
      expect(retry.status).toBe(200);
      expect(retry.data.outcome).toBe('DUPLICATE');
      expect(
        (await as('ha').get(`${base}/questions/${index}/results`)).status,
      ).toBe(409);
      await withDb((db) =>
        db.query(
          `UPDATE live_sessions SET question_started_at=now()-interval '121 seconds' WHERE id=$1`,
          [created.data.id],
        ),
      );
      const stats = await as('ha').get(`${base}/questions/${index}/results`);
      expect(stats.status).toBe(200);
      expect(stats.data.total).toBe(1);
      if ([2, 3, 4].includes(index))
        expect(stats.data.distribution).toEqual([
          expect.objectContaining({ count: 1 }),
        ]);
      if (index === 5) expect(stats.data.counts).toEqual([0, 1]);
      if (index === 6) {
        expect(stats.data.responses[0].text).toBe('Cần thêm ví dụ CSC10004');
        expect(
          (await as('minh').get(`${base}/questions/${index}/results`)).status,
        ).toBe(403);
        expect(
          (
            await as('ha').patch(
              `${base}/questions/${index}/answers/${joined.data.participant.id}`,
              { hidden: true },
            )
          ).status,
        ).toBe(204);
        const hidden = await as('ha').get(`${base}/questions/${index}/results`);
        expect(hidden.data.responses[0].hidden).toBe(true);
      }
      if (index < rows.length - 1)
        expect(
          (await as('ha').post(`${base}/next-question`, { fromIndex: index }))
            .status,
        ).toBe(200);
    }
    expect((await as('ha').post(`${base}/end`)).status).toBe(200);
    const board = await as('ha').get(`${base}/leaderboard`);
    expect(board.status).toBe(200);
    expect(board.data.rows[0].score).toBe(500);
    const report = await as('ha').get(`${base}/report`);
    expect(report.status).toBe(200);
    expect(report.data.participants[0].score).toBe(500);
    expect(report.data.participants[0].accuracy).toBe(100);
  });

  it('dùng tên tài khoản, chỉ người đã vào được kết nối lại khi chạy và không vào sau kết thúc', async () => {
    const created = await as('ha').post('/live-sessions', {
      quizId: QUIZZES.cppPrivate,
      kind: 'CLASS',
      classId: CLASSES.haClass,
      advanceMode: 'TEACHER',
      questionDuration: 120,
    });
    if (!expectStatus(created, [201], 'tạo live lớp')) return;
    const url = `/live-sessions/${created.data.id}`;
    const found = await anon().get(`/live-rooms/${created.data.pin}`);
    if (!expectStatus(found, [200], 'tìm live lớp bằng PIN từ link')) return;
    expect(found.data).toMatchObject({
      kind: 'CLASS',
      sessionId: created.data.id,
    });
    if (
      !expectStatus(
        await anon().post(`${url}/participants`, {}),
        [401],
        'khách phải đăng nhập live lớp',
      )
    )
      return;
    const outsider = await as('dat').post(`${url}/participants`, {});
    if (!expectStatus(outsider, [403], 'ngoài lớp biết PIN vẫn bị chặn'))
      return;
    expect(outsider.data.code).toBe('NOT_IN_CLASS_ROSTER');
    const joined = await as('chi').post(`${url}/participants`, {});
    if (!expectStatus(joined, [201], 'Chi vào không gửi tên')) return;
    expect(joined.data.participant.name).toBe('Hoàng Lan Chi');
    if (
      !expectStatus(
        await as('ha').post(`${url}/start`),
        [200],
        'bắt đầu live lớp',
      )
    )
      return;
    const restored = await as('chi').post(`${url}/participants`, {});
    if (!expectStatus(restored, [201], 'Chi kết nối lại khi đang chạy')) return;
    expect(restored.data.participant.id).toBe(joined.data.participant.id);
    expect(restored.data.participantToken).not.toBe(
      joined.data.participantToken,
    );
    const state = await participant(restored.data.participantToken).get(
      `${url}/participants/me`,
    );
    if (!expectStatus(state, [200], 'vé mới đọc đúng người và câu')) return;
    expect(state.data.participant.id).toBe(joined.data.participant.id);
    expect(state.data.question.index).toBe(0);
    const late = await as('minh').post(`${url}/participants`, {});
    if (
      !expectStatus(
        late,
        [409],
        'thành viên lớp chưa tham gia bị chặn khi đã chạy',
      )
    )
      return;
    expect(late.data.code).toBe('LIVE_ALREADY_STARTED');
    if (
      !expectStatus(
        await as('ha').post(`${url}/end`),
        [200],
        'kết thúc live lớp',
      )
    )
      return;
    const closed = await as('chi').post(`${url}/participants`, {});
    if (!expectStatus(closed, [409], 'không vào lại sau kết thúc')) return;
    expect(closed.data.code).toBe('LIVE_ENDED');
  });
});
