import { Inject, Injectable, NotImplementedException } from '@nestjs/common';
import {
  PAPER_LIMITS,
  PAPER_QUESTION_TYPES,
  questionTypeOf,
  type AnyQuestionSnapshot,
  type Paginated,
  type PaperExamDetail,
  type PaperExamResults,
  type PaperExamSummary,
  type PublishPaperExamResponse,
} from '@aquora/contracts';
import type { Prisma } from '../../generated/prisma/client';
import type { AuthUser } from '../../common/auth/auth-user';
import { AppError } from '../../common/errors/app-error';
import { paginate, toOrderBy, toSkipTake } from '../../common/http/paginated';
import { shuffledIndexes, toQuestionSnapshot } from '../../common/questions';
import { ClockService } from '../../infrastructure/clock/clock.service';
import type {
  CreatePaperExamDto,
  PaperExamQueryDto,
  PdfQueryDto,
  UpdatePaperAnswerKeyDto,
  UpdatePaperExamDto,
} from './paper-exams.dto';
import {
  toPaperExamDetail,
  toPaperExamSummary,
  toPaperExamVersionView,
} from './paper-exams.mapper';
import {
  PAPER_EXAM_PDF,
  type PaperExamPdfInput,
  type PaperExamPdfRenderer,
} from './paper-exams.pdf';
import { PaperExamsPolicy } from './paper-exams.policy';
import {
  PAPER_EXAMS_REPOSITORY,
  type NewPaperExamVersion,
  type PaperExamsRepository,
  type PaperExamWithVersions,
} from './paper-exams.repository';

/**
 * Use case của bài kiểm tra giấy (E12, BRD v0.7 BR-TEA-10, RB-47 đến RB-53). Đặc tả: docs/backend/paper-exams.md.
 * - F21 (SCRUM-156): tạo bài, mã đề, chốt đề, xuất PDF.
 * - F23 (SCRUM-158): sửa đáp án và chấm lại, kết quả, xuất Excel, công bố vào bảng điểm lớp.
 * Phiếu quét và nhận dạng (F22) ở PaperSheetsService. Mẫu viết hàm: list() và get() ở đây.
 */
@Injectable()
export class PaperExamsService {
  constructor(
    @Inject(PAPER_EXAMS_REPOSITORY)
    private readonly repo: PaperExamsRepository,
    private readonly policy: PaperExamsPolicy,
    @Inject(PAPER_EXAM_PDF)
    private readonly renderer: PaperExamPdfRenderer,
    private readonly clock: ClockService,
  ) {}

  /**
   * GET /paper-exams — bài kiểm tra giấy tôi tạo (mẫu đã làm).
   * Quy tắc: chỉ bài của user.id; lọc classId, status; `q` tìm theo tên; sort createdAt, title (mặc định "-createdAt").
   */
  async list(
    user: AuthUser,
    query: PaperExamQueryDto,
  ): Promise<Paginated<PaperExamSummary>> {
    const { items, total } = await this.repo.listExams({
      ownerId: user.id,
      classId: query.classId,
      status: query.status,
      q: query.q,
      ...toSkipTake(query),
      orderBy: toOrderBy(query.sort, ['createdAt', 'title'], {
        createdAt: 'desc',
      }),
    });
    return paginate(items.map(toPaperExamSummary), total, query);
  }

  /** GET /paper-exams/{id} — chi tiết cho chủ bài, có đáp án và mã đề (mẫu đã làm). */
  async get(user: AuthUser, examId: string): Promise<PaperExamDetail> {
    return toPaperExamDetail(await this.findOwned(user, examId));
  }

  /**
   * POST /paper-exams — tạo bài từ quiz của môn, gắn một lớp (F21, RB-47, RB-48).
   * Quy tắc:
   * - Lớp phải tồn tại (CLASS_NOT_FOUND), chưa lưu trữ (CLASS_ARCHIVED), người gọi là Giảng viên trong tổ chức
   *   của lớp (policy.assertTeacherIn) và là chủ lớp (NOT_OWNER).
   * - Quiz của người gọi (NOT_OWNER), đã xuất bản (QUIZ_NOT_PUBLISHED, RB-03).
   * - Chụp câu bằng toQuestionSnapshot (common/questions.ts); chỉ giữ dạng trong PAPER_QUESTION_TYPES, câu khác
   *   ghi vào excluded { quizIndex, type, text } (RB-47). Không còn câu nào: PAPER_EXAM_NO_QUESTIONS; nhiều hơn
   *   PAPER_LIMITS.capacity[layout]: PAPER_EXAM_TOO_MANY_QUESTIONS (gợi ý chọn bố cục lớn hơn).
   * - title mặc định là tên quiz; mã đề sinh bằng buildVersions; trạng thái DRAFT.
   */
  async create(
    user: AuthUser,
    dto: CreatePaperExamDto,
  ): Promise<PaperExamDetail> {
    const classroom = await this.repo.findClassById(dto.classId);
    if (!classroom)
      throw new AppError('CLASS_NOT_FOUND', 'Không tìm thấy lớp.');
    this.policy.assertTeacherIn(user, classroom.orgId);
    this.policy.assertOwner(user, classroom);
    if (classroom.archivedAt)
      throw new AppError(
        'CLASS_ARCHIVED',
        'Lớp đã lưu trữ, không tạo bài mới được.',
      );

    const quiz = await this.repo.findQuizForPaper(dto.quizId);
    if (!quiz) throw new AppError('QUIZ_NOT_FOUND', 'Không tìm thấy quiz.');
    this.policy.assertOwner(user, quiz);
    if (quiz.status !== 'PUBLISHED')
      throw new AppError(
        'QUIZ_NOT_PUBLISHED',
        'Quiz chưa xuất bản, không tạo bài kiểm tra giấy được.',
      );

    const questions: AnyQuestionSnapshot[] = [];
    const excluded: { quizIndex: number; type: string; text: string }[] = [];

    quiz.questions.forEach((q, quizIndex) => {
      const snapshot = toQuestionSnapshot(q);
      const type = questionTypeOf(snapshot);
      if (PAPER_QUESTION_TYPES.includes(type)) {
        questions.push(snapshot);
      } else {
        excluded.push({ quizIndex, type, text: q.text });
      }
    });

    if (questions.length === 0)
      throw new AppError(
        'PAPER_EXAM_NO_QUESTIONS',
        'Quiz không có câu nào in được trên phiếu (chỉ nhận trắc nghiệm một đáp án, nhiều đáp án và Đúng/Sai).',
      );

    const capacity = PAPER_LIMITS.capacity[dto.layout];
    if (questions.length > capacity)
      throw new AppError(
        'PAPER_EXAM_TOO_MANY_QUESTIONS',
        `Số câu (${questions.length}) vượt quá sức chứa của bố cục ${dto.layout} (${capacity} câu). Hãy chọn bố cục lớn hơn.`,
      );

    const title = dto.title?.trim() || quiz.title;
    const versions = this.buildVersions(
      questions,
      dto.versionCount,
      dto.shuffleQuestions,
      dto.shuffleOptions,
    );

    const created = await this.repo.createExam({
      ownerId: user.id,
      classId: classroom.id,
      quizId: quiz.id,
      title,
      layout: dto.layout,
      versionCount: dto.versionCount,
      shuffleQuestions: dto.shuffleQuestions,
      shuffleOptions: dto.shuffleOptions,
      questions: questions as unknown as Prisma.InputJsonValue,
      excluded: excluded as unknown as Prisma.InputJsonValue,
      versions,
    });

    return toPaperExamDetail(created);
  }

  /**
   * PATCH /paper-exams/{id} — đổi tên, bố cục, số mã đề, cách trộn (F21).
   * Quy tắc: findOwned; policy.assertDraft (đổi tên thì được ở mọi trạng thái trừ PUBLISHED); đổi layout kiểm tra
   * lại sức chứa; đổi layout, versionCount hay cách trộn thì sinh lại mã đề (buildVersions).
   */
  async update(
    user: AuthUser,
    examId: string,
    dto: UpdatePaperExamDto,
  ): Promise<PaperExamDetail> {
    const exam = await this.findOwned(user, examId);
    if (exam.status === 'PUBLISHED')
      throw new AppError(
        'PAPER_EXAM_PUBLISHED',
        'Bài đã công bố điểm, không sửa được nữa.',
      );

    const altersStructure =
      dto.layout !== undefined ||
      dto.versionCount !== undefined ||
      dto.shuffleQuestions !== undefined ||
      dto.shuffleOptions !== undefined;

    if (altersStructure) {
      this.policy.assertDraft(exam);
    }

    const nextLayout = dto.layout ?? exam.layout;
    const questions = exam.questions as unknown as AnyQuestionSnapshot[];
    const capacity = PAPER_LIMITS.capacity[nextLayout];
    if (questions.length > capacity)
      throw new AppError(
        'PAPER_EXAM_TOO_MANY_QUESTIONS',
        `Số câu (${questions.length}) vượt quá sức chứa của bố cục ${nextLayout} (${capacity} câu).`,
      );

    let versions: NewPaperExamVersion[] | undefined;
    if (altersStructure) {
      const nextVersionCount = dto.versionCount ?? exam.versionCount;
      const nextShuffleQuestions =
        dto.shuffleQuestions ?? exam.shuffleQuestions;
      const nextShuffleOptions = dto.shuffleOptions ?? exam.shuffleOptions;
      versions = this.buildVersions(
        questions,
        nextVersionCount,
        nextShuffleQuestions,
        nextShuffleOptions,
      );
    }

    const updated = await this.repo.updateExam(examId, {
      ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
      ...(dto.layout !== undefined ? { layout: dto.layout } : {}),
      ...(dto.versionCount !== undefined
        ? { versionCount: dto.versionCount }
        : {}),
      ...(dto.shuffleQuestions !== undefined
        ? { shuffleQuestions: dto.shuffleQuestions }
        : {}),
      ...(dto.shuffleOptions !== undefined
        ? { shuffleOptions: dto.shuffleOptions }
        : {}),
      ...(versions ? { versions } : {}),
    });

    return toPaperExamDetail(updated);
  }

  /** POST /paper-exams/{id}/versions — trộn lại mọi mã đề (F21). Chỉ khi DRAFT (policy.assertDraft). */
  async regenerateVersions(
    user: AuthUser,
    examId: string,
  ): Promise<PaperExamDetail> {
    const exam = await this.findOwned(user, examId);
    this.policy.assertDraft(exam);
    const questions = exam.questions as unknown as AnyQuestionSnapshot[];
    const versions = this.buildVersions(
      questions,
      exam.versionCount,
      exam.shuffleQuestions,
      exam.shuffleOptions,
    );
    const updated = await this.repo.updateExam(examId, { versions });
    return toPaperExamDetail(updated);
  }

  /**
   * POST /paper-exams/{id}/lock — chốt đề trước khi in và quét (F21, RB-48).
   * Quy tắc: DRAFT → SCANNING, lockedAt = clock.now(); gọi lặp khi đã SCANNING trả cùng kết quả; PUBLISHED thì
   * PAPER_EXAM_PUBLISHED. Sau khi chốt không đổi mã đề nữa (phiếu đã in dựa vào mã đề).
   */
  async lock(user: AuthUser, examId: string): Promise<PaperExamDetail> {
    const exam = await this.findOwned(user, examId);
    if (exam.status === 'PUBLISHED')
      throw new AppError('PAPER_EXAM_PUBLISHED', 'Bài đã công bố điểm.');
    if (exam.status === 'SCANNING') return toPaperExamDetail(exam);

    const updated = await this.repo.updateExam(examId, {
      status: 'SCANNING',
      lockedAt: this.clock.now(),
    });
    return toPaperExamDetail(updated);
  }

  /** DELETE /paper-exams/{id} — xoá bài chưa có phiếu (F21). Có phiếu thì PAPER_EXAM_LOCKED. Trả 204. */
  async remove(user: AuthUser, examId: string): Promise<void> {
    const exam = await this.findOwned(user, examId);
    if (exam._count.sheets > 0)
      throw new AppError(
        'PAPER_EXAM_LOCKED',
        'Bài đã có phiếu làm bài, không thể xoá.',
      );
    await this.repo.deleteExam(examId);
  }

  /**
   * GET /paper-exams/{id}/pdf — PDF đề theo mã đề, phiếu trống hoặc phiếu in sẵn tên cả lớp (F21).
   * Quy tắc: kind = exam cần version thuộc bài (VALIDATION_FAILED nếu thiếu, NOT_FOUND nếu không có);
   * roster-sheets lấy repo.listRoster(classId); in được cả khi DRAFT (in thử) để kiểm tra bố cục.
   */
  async pdf(
    user: AuthUser,
    examId: string,
    query: PdfQueryDto,
  ): Promise<Buffer> {
    const exam = await this.findOwned(user, examId);
    const input: PaperExamPdfInput = {
      examId: exam.id,
      title: exam.title,
      className: exam.classroom.name,
      layout: exam.layout,
      questions: exam.questions as unknown as AnyQuestionSnapshot[],
    };

    if (query.kind === 'exam') {
      if (!query.version)
        throw new AppError(
          'VALIDATION_FAILED',
          'Cần mã đề khi xuất PDF đề thi.',
        );
      const version = exam.versions.find((v) => v.code === query.version);
      if (!version)
        throw new AppError(
          'NOT_FOUND',
          `Không tìm thấy mã đề ${query.version}.`,
        );
      return this.renderer.renderExam(input, toPaperExamVersionView(version));
    }

    if (query.kind === 'sheet') {
      return this.renderer.renderSheets(input, null);
    }

    // roster-sheets
    const students = await this.repo.listRoster(exam.classId);
    return this.renderer.renderSheets(input, students);
  }

  /**
   * Sinh mã đề (F21, RB-48). Mã đề là "101", "102"… theo thứ tự. shuffleQuestions trộn thứ tự câu; shuffleOptions
   * trộn lựa chọn của SINGLE_CHOICE và MULTIPLE_CHOICE (TRUE_FALSE giữ Đúng ở A, Sai ở B). Dùng shuffledIndexes
   * ở common/questions.ts. versionCount 1 và không trộn thì questionOrder, optionOrders là thứ tự gốc.
   */
  buildVersions(
    questions: readonly AnyQuestionSnapshot[],
    versionCount: number,
    shuffleQuestions: boolean,
    shuffleOptions: boolean,
  ): NewPaperExamVersion[] {
    const versions: NewPaperExamVersion[] = [];
    for (let v = 0; v < versionCount; v++) {
      const code = String(101 + v);
      const questionOrder = shuffleQuestions
        ? shuffledIndexes(questions.length)
        : Array.from({ length: questions.length }, (_, i) => i);

      const optionOrders = questionOrder.map((qIdx) => {
        const q = questions[qIdx];
        const type = questionTypeOf(q);
        if (type === 'TRUE_FALSE') {
          return [0, 1];
        }
        const optCount =
          'options' in q && Array.isArray(q.options) ? q.options.length : 4;
        return shuffleOptions
          ? shuffledIndexes(optCount)
          : Array.from({ length: optCount }, (_, j) => j);
      });

      versions.push({
        code,
        questionOrder,
        optionOrders,
      });
    }
    return versions;
  }

  /**
   * PATCH /paper-exams/{id}/questions/{index} — sửa đáp án đúng của một câu rồi chấm lại mọi phiếu (F23, RB-52).
   * Quy tắc: policy.assertScanning; index ngoài khoảng thì NOT_FOUND; chỉ nhận trường đúng dạng câu (SINGLE_CHOICE:
   * correctIndex; MULTIPLE_CHOICE: correctIndexes ≥ 1; TRUE_FALSE: correct), sai thì VALIDATION_FAILED;
   * chấm lại bằng gradePaperSheet (@aquora/contracts) và repo.updateSheetResults trong cùng lượt.
   */
  async updateAnswerKey(
    user: AuthUser,
    examId: string,
    index: number,
    dto: UpdatePaperAnswerKeyDto,
  ): Promise<PaperExamDetail> {
    const exam = await this.findOwned(user, examId);
    throw new NotImplementedException(
      `TODO(SCRUM-158): sửa đáp án câu ${index} của bài ${exam.id} thành ${JSON.stringify(dto)} và chấm lại`,
    );
  }

  /**
   * GET /paper-exams/{id}/results — kết quả và thống kê từng câu (F23).
   * Quy tắc: chỉ phiếu CONFIRMED vào rows và thống kê; missingStudents là sinh viên trong listRoster chưa có phiếu
   * CONFIRMED; thống kê theo câu và lựa chọn gốc (toOriginalAnswers); averageGrade10 làm tròn 2 chữ số.
   */
  async results(user: AuthUser, examId: string): Promise<PaperExamResults> {
    const exam = await this.findOwned(user, examId);
    throw new NotImplementedException(
      `TODO(SCRUM-158): tổng hợp kết quả bài ${exam.id}`,
    );
  }

  /** GET /paper-exams/{id}/results.xlsx — xuất Excel: MSSV, họ tên, mã đề, số câu đúng, điểm thang 10 (F23). */
  async exportResults(user: AuthUser, examId: string): Promise<Buffer> {
    const exam = await this.findOwned(user, examId);
    throw new NotImplementedException(
      `TODO(SCRUM-158): xuất Excel kết quả bài ${exam.id}`,
    );
  }

  /**
   * POST /paper-exams/{id}/publish — công bố điểm vào bảng điểm lớp (F23, RB-51; cần bảng điểm lớp của F16).
   * Quy tắc: policy.assertScanning; còn phiếu NEEDS_REVIEW thì PAPER_SHEETS_NEED_REVIEW; chỉ phiếu CONFIRMED có
   * accountId mới vào bảng điểm; SCANNING → PUBLISHED, publishedAt = clock.now(); gọi lặp khi đã công bố trả
   * cùng kết quả.
   */
  async publish(
    user: AuthUser,
    examId: string,
  ): Promise<PublishPaperExamResponse> {
    const exam = await this.findOwned(user, examId);
    throw new NotImplementedException(
      `TODO(SCRUM-158): công bố điểm bài ${exam.id} vào bảng điểm lớp ${exam.classId}`,
    );
  }

  /** Khung dựng sẵn: không có thì PAPER_EXAM_NOT_FOUND; không phải chủ bài thì NOT_OWNER (RB-19). */
  private async findOwned(
    user: AuthUser,
    examId: string,
  ): Promise<PaperExamWithVersions> {
    const exam = await this.repo.findExamById(examId);
    if (!exam)
      throw new AppError(
        'PAPER_EXAM_NOT_FOUND',
        'Không tìm thấy bài kiểm tra giấy.',
      );
    this.policy.assertOwner(user, exam);
    return exam;
  }
}
