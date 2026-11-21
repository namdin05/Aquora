import { Inject, Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_QUESTIONS,
  MAX_QUIZ_QUESTIONS,
  type ImportQuestionRowError,
  type ImportQuestionsPreviewResponse,
  type Paginated,
  type QuestionInput,
  type QuizDetail,
  type QuizSummary,
  type QuizValidation,
} from '@aquora/contracts';
import type { AuthUser } from '../../common/auth/auth-user';
import { AppError } from '../../common/errors/app-error';
import { paginate, toOrderBy, toSkipTake } from '../../common/http/paginated';
import { ClockService } from '../../infrastructure/clock/clock.service';
import type {
  DuplicateQuizDto,
  ImportQuestionsDto,
  PublishQuizDto,
  QuizQueryDto,
  SaveQuizDto,
  UpdateQuizVisibilityDto,
} from './quizzes.dto';
import { toQuizDetail, toQuizSummary } from './quizzes.mapper';
import { QuizzesPolicy } from './quizzes.policy';
import {
  QUIZZES_REPOSITORY,
  type QuizWithQuestions,
  type QuizzesRepository,
} from './quizzes.repository';

/**
 * Use case của thư viện và soạn quiz (E3, SCRUM-91). Đặc tả sống: hành động createQuiz, saveQuiz,
 * duplicateQuiz, publishQuiz, createRevision, publishRevision, setQuizVisibility ở apps/web/src/mock/store.ts.
 *
 * Mẫu đã làm: list() và get() — đọc phần này trước khi viết các hàm TODO.
 */
@Injectable()
export class QuizzesService {
  constructor(
    @Inject(QUIZZES_REPOSITORY) private readonly repo: QuizzesRepository,
    private readonly policy: QuizzesPolicy,
    private readonly clock: ClockService,
  ) {}

  /** GET /quizzes — thư viện của tôi (T-01, BR-TEA-02). Mẫu đã làm. */
  async list(
    user: AuthUser,
    query: QuizQueryDto,
  ): Promise<Paginated<QuizSummary>> {
    const { items, total } = await this.repo.listByOwner({
      ownerId: user.id,
      status: query.status,
      q: query.q,
      ...toSkipTake(query),
      orderBy: toOrderBy(query.sort, ['updatedAt', 'title', 'createdAt'], {
        updatedAt: 'desc',
      }),
    });
    return paginate(items.map(toQuizSummary), total, query);
  }

  /** GET /quizzes/{id} — nội dung đầy đủ cho chủ sở hữu (T-02). Mẫu đã làm. */
  async get(user: AuthUser, quizId: string): Promise<QuizDetail> {
    const quiz = await this.findOwned(user, quizId);
    return toQuizDetail(quiz);
  }

  /**
   * POST /quizzes — tạo quiz nháp (T-01).
   * Quy tắc: chỉ tài khoản thường (policy.assertCanAuthor, RB-43); quiz mới riêng tư, tên
   * "Quiz chưa đặt tên", một câu trống 4 lựa chọn rỗng, correctIndex null.
   */
  async create(user: AuthUser): Promise<QuizDetail> {
    this.policy.assertCanAuthor(user);
    const quiz = await this.repo.createDraft(user.id, {
      title: 'Quiz chưa đặt tên',
      description: '',
      questions: [{ text: '', options: ['', '', '', ''], correctIndex: null }],
    });
    return toQuizDetail(quiz);
  }

  /**
   * PUT /quizzes/{id} — lưu bản nháp (T-02, BR-TEA-03).
   * Quy tắc: chủ sở hữu; chỉ sửa quiz DRAFT (quiz đã xuất bản sửa qua bản sửa, RB-04);
   * repo.saveDraft trả null thì ném VERSION_CONFLICT để giao diện báo có bản lưu mới hơn.
   */
  async save(
    user: AuthUser,
    quizId: string,
    dto: SaveQuizDto,
  ): Promise<QuizDetail> {
    this.policy.assertCanAuthor(user);
    const quiz = await this.findOwned(user, quizId);
    if (quiz.status !== 'DRAFT')
      throw new AppError(
        'VERSION_CONFLICT',
        'Quiz đã xuất bản; hãy tạo bản sửa.',
      );
    const saved = await this.repo.saveDraft(quizId, dto.version, {
      title: dto.title,
      description: dto.description,
      questions: dto.questions,
    });
    if (!saved)
      throw new AppError(
        'VERSION_CONFLICT',
        'Quiz đã thay đổi. Hãy tải lại trước khi lưu.',
      );
    return toQuizDetail(saved);
  }

  /**
   * PATCH /quizzes/{id} — bật hoặc tắt công khai (T-03, RB-45).
   * Quy tắc: chủ sở hữu; chỉ quiz PUBLISHED mới công khai được (QUIZ_NOT_PUBLISHED); tắt thì biến
   * khỏi trang chủ ngay.
   */
  async updateVisibility(
    user: AuthUser,
    quizId: string,
    dto: UpdateQuizVisibilityDto,
  ): Promise<QuizDetail> {
    this.policy.assertCanAuthor(user);
    const quiz = await this.findOwned(user, quizId);
    if (dto.visibility === 'PUBLIC' && quiz.status !== 'PUBLISHED')
      throw new AppError(
        'QUIZ_NOT_PUBLISHED',
        'Chỉ quiz đã xuất bản mới được công khai.',
      );
    await this.repo.setVisibility(quizId, dto.visibility);
    return this.get(user, quizId);
  }

  /**
   * DELETE /quizzes/{id}.
   * Quy tắc: chủ sở hữu; quiz đã có live hay bài giao thì không xoá (QUIZ_HAS_ACTIVITIES) để giữ báo cáo.
   */
  async remove(user: AuthUser, quizId: string): Promise<void> {
    this.policy.assertCanAuthor(user);
    await this.findOwned(user, quizId);
    if ((await this.repo.countActivities(quizId)) > 0)
      throw new AppError(
        'QUIZ_HAS_ACTIVITIES',
        'Không thể xoá quiz đã có hoạt động.',
      );
    await this.repo.delete(quizId);
  }

  /**
   * GET /quizzes/{id}/validation — danh sách lỗi trước khi xuất bản (T-03).
   * Quy tắc (RB-01, RB-02): có tên; ít nhất 1 câu; mỗi câu có nội dung, đủ 4 lựa chọn không rỗng,
   * đúng một đáp án (correctIndex 0..3). Giống apps/web/src/screens/teacher/validate.ts.
   */
  async validate(user: AuthUser, quizId: string): Promise<QuizValidation> {
    this.policy.assertCanAuthor(user);
    const quiz = await this.findOwned(user, quizId);
    return this.validateContent(quiz);
  }

  /**
   * POST /quizzes/{id}/publish — xuất bản (T-03, RB-03, RB-45).
   * Quy tắc: chủ sở hữu; không phải bản sửa (bản sửa dùng publishRevision); còn lỗi thì ném
   * QUIZ_INVALID kèm fieldErrors từ validate(); đặt PUBLISHED, publishedAt = clock.now(), visibility theo dto.
   */
  async publish(
    user: AuthUser,
    quizId: string,
    dto: PublishQuizDto,
  ): Promise<QuizDetail> {
    this.policy.assertCanAuthor(user);
    const quiz = await this.findOwned(user, quizId);
    if (quiz.revisionOfId !== null)
      throw new AppError(
        'VERSION_CONFLICT',
        'Bản sửa phải được xuất bản qua quiz gốc.',
      );
    this.assertValidContent(quiz);
    await this.repo.publish(quizId, dto.visibility, this.clock.now());
    return this.get(user, quizId);
  }

  /**
   * POST /quizzes/{id}/duplicate — nhân bản (T-01, P-02, RB-45).
   * Quy tắc: policy.assertCanDuplicate; bản sao là nháp riêng tư của người gọi, plays 0, không liên kết
   * bản gốc; tên mặc định "<tên gốc> (bản sao)".
   */
  async duplicate(
    user: AuthUser,
    quizId: string,
    dto: DuplicateQuizDto,
  ): Promise<QuizDetail> {
    this.policy.assertCanAuthor(user);
    const quiz = await this.repo.findById(quizId);
    if (!quiz) throw new AppError('QUIZ_NOT_FOUND', 'Không tìm thấy quiz.');
    this.policy.assertCanDuplicate(user, quiz);
    const copy = await this.repo.createDraft(user.id, {
      title: dto.title ?? `${quiz.title} (bản sao)`,
      description: quiz.description,
      questions: quiz.questions.map((question) => ({
        text: question.text,
        options: [...question.options],
        correctIndex: question.correctIndex,
      })),
    });
    return toQuizDetail(copy);
  }

  /** GET /quizzes/{id}/revision — bản sửa đang có; không có thì REVISION_NOT_FOUND. Chủ sở hữu. */
  async getRevision(user: AuthUser, quizId: string): Promise<QuizDetail> {
    this.policy.assertCanAuthor(user);
    await this.findOwned(user, quizId);
    const revision = await this.repo.findRevisionOf(quizId);
    if (!revision)
      throw new AppError('REVISION_NOT_FOUND', 'Chưa có bản sửa của quiz.');
    return toQuizDetail(revision);
  }

  /**
   * POST /quizzes/{id}/revision — tạo bản sửa của quiz đã xuất bản (T-02, RB-04).
   * Quy tắc: chủ sở hữu; quiz phải PUBLISHED (QUIZ_NOT_PUBLISHED); đã có bản sửa thì trả bản đó.
   */
  async createRevision(user: AuthUser, quizId: string): Promise<QuizDetail> {
    this.policy.assertCanAuthor(user);
    const quiz = await this.findOwned(user, quizId);
    if (quiz.status !== 'PUBLISHED')
      throw new AppError(
        'QUIZ_NOT_PUBLISHED',
        'Chỉ tạo bản sửa cho quiz đã xuất bản.',
      );
    const existing = await this.repo.findRevisionOf(quizId);
    if (existing) return toQuizDetail(existing);
    const revision = await this.repo.createDraft(
      user.id,
      {
        title: quiz.title,
        description: quiz.description,
        questions: quiz.questions.map((question) => ({
          text: question.text,
          options: [...question.options],
          correctIndex: question.correctIndex,
        })),
      },
      quizId,
    );
    return toQuizDetail(revision);
  }

  /**
   * POST /quizzes/{id}/revision/publish — xuất bản bản sửa (T-03, RB-04).
   * Quy tắc: chủ sở hữu; bản sửa hợp lệ như publish(); repo.applyRevision chép nội dung vào quiz gốc.
   * Live và bài giao đã mở giữ bản chụp cũ nên không bị ảnh hưởng.
   */
  async publishRevision(user: AuthUser, quizId: string): Promise<QuizDetail> {
    this.policy.assertCanAuthor(user);
    const quiz = await this.findOwned(user, quizId);
    if (quiz.status !== 'PUBLISHED' || quiz.revisionOfId !== null)
      throw new AppError(
        'QUIZ_NOT_PUBLISHED',
        'Chỉ áp dụng bản sửa cho quiz gốc đã xuất bản.',
      );
    const revision = await this.repo.findRevisionOf(quizId);
    if (!revision)
      throw new AppError('REVISION_NOT_FOUND', 'Chưa có bản sửa của quiz.');
    this.policy.assertOwner(user, revision);
    if (
      revision.status !== 'DRAFT' ||
      revision.revisionOfId !== quizId ||
      revision.id === quizId
    )
      throw new AppError(
        'VERSION_CONFLICT',
        'Bản sửa không còn đúng trạng thái hoặc không thuộc quiz gốc.',
      );
    this.assertValidContent(revision);
    await this.repo.applyRevision(revision.id, quizId, this.clock.now());
    return this.get(user, quizId);
  }

  private assertValidContent(quiz: QuizWithQuestions): void {
    const validation = this.validateContent(quiz);
    if (!validation.valid)
      throw new AppError(
        'QUIZ_INVALID',
        'Quiz chưa hợp lệ. Hãy sửa các lỗi trước khi xuất bản.',
        validation.issues.map((issue) => ({
          field:
            issue.questionIndex === null
              ? issue.field
              : `questions[${issue.questionIndex}].${issue.field}`,
          message: issue.message,
        })),
      );
  }

  private validateContent(quiz: QuizWithQuestions): QuizValidation {
    const issues: QuizValidation['issues'] = [];
    if (!quiz.title.trim())
      issues.push({
        questionIndex: null,
        field: 'title',
        message: 'Quiz chưa có tên.',
      });
    if (quiz.questions.length < 1 || quiz.questions.length > MAX_QUIZ_QUESTIONS)
      issues.push({
        questionIndex: null,
        field: 'questions',
        message: `Quiz phải có từ 1 đến ${MAX_QUIZ_QUESTIONS} câu hỏi.`,
      });
    quiz.questions.forEach((question, questionIndex) => {
      if (!question.text.trim())
        issues.push({
          questionIndex,
          field: 'text',
          message: 'Thiếu nội dung câu hỏi.',
        });
      if (
        question.options.length !== 4 ||
        question.options.some((option) => !option.trim())
      )
        issues.push({
          questionIndex,
          field: 'options',
          message: 'Mỗi câu có đúng 4 lựa chọn không trống.',
        });
      if (
        question.correctIndex === null ||
        !Number.isInteger(question.correctIndex) ||
        question.correctIndex < 0 ||
        question.correctIndex > 3
      )
        issues.push({
          questionIndex,
          field: 'correctIndex',
          message: 'Chọn một đáp án đúng từ 0 đến 3.',
        });
    });
    return { valid: issues.length === 0, issues };
  }

  /**
   * POST /quizzes/import/preview — đọc và kiểm tra file câu hỏi (.json, .csv, .xlsx).
   * Quy tắc (F9, SCRUM-144): chỉ tài khoản thường (RB-43); dung lượng ≤ 2 MB; tối đa 200 câu;
   * kiểm tra từng dòng và báo lỗi kèm số dòng bằng tiếng Việt.
   */
  async previewImport(
    user: AuthUser,
    dto: ImportQuestionsDto,
  ): Promise<ImportQuestionsPreviewResponse> {
    this.policy.assertCanAuthor(user);
    const buffer = this.decodeImportBuffer(dto.contentBase64);
    const ext = this.getFileExtension(dto.fileName);
    const defaultTitle =
      this.stripExtension(dto.fileName) || 'Quiz nhập từ file';

    let parsed: { title?: string; rows: RawImportRow[] };
    if (ext === '.json') {
      parsed = this.parseJsonRows(buffer);
    } else if (ext === '.csv') {
      parsed = { rows: this.parseCsvRows(buffer) };
    } else if (ext === '.xlsx') {
      parsed = { rows: await this.parseXlsxRows(buffer) };
    } else {
      throw new AppError(
        'VALIDATION_FAILED',
        'Định dạng file không hỗ trợ. Chỉ nhận .json, .csv (UTF-8) hoặc .xlsx.',
      );
    }

    if (parsed.rows.length === 0)
      throw new AppError('VALIDATION_FAILED', 'File không có câu hỏi nào.');
    if (parsed.rows.length > MAX_IMPORT_QUESTIONS)
      throw new AppError(
        'VALIDATION_FAILED',
        `Mỗi lần nhập tối đa ${MAX_IMPORT_QUESTIONS} câu hỏi (file có ${parsed.rows.length} câu).`,
      );

    const questions: QuestionInput[] = [];
    const errors: ImportQuestionRowError[] = [];
    for (const row of parsed.rows) {
      const validated = this.validateImportRow(row);
      if (validated.question) questions.push(validated.question);
      if (validated.error) errors.push(validated.error);
    }

    const suggestedTitle = (
      dto.title?.trim() ||
      parsed.title?.trim() ||
      defaultTitle
    ).slice(0, 120);

    return {
      fileName: dto.fileName,
      suggestedTitle,
      totalRows: parsed.rows.length,
      validCount: questions.length,
      errorCount: errors.length,
      questions,
      errors,
    };
  }

  /**
   * POST /quizzes/import — tạo quiz nháp mới từ file hợp lệ (T-01, F9).
   * Nguyên tắc all-or-nothing: có bất kỳ dòng lỗi nào thì từ chối toàn bộ, không ghi DB.
   */
  async importAsNewQuiz(
    user: AuthUser,
    dto: ImportQuestionsDto,
  ): Promise<QuizDetail> {
    const preview = await this.previewImport(user, dto);
    this.assertNoImportErrors(preview);
    const created = await this.repo.createDraft(user.id, {
      title: preview.suggestedTitle || 'Quiz nhập từ file',
      description: '',
      questions: preview.questions,
    });
    return toQuizDetail(created);
  }

  /**
   * POST /quizzes/{id}/questions/import — thêm câu hỏi từ file vào cuối quiz nháp (T-02, F9).
   * Thay thế câu trống mặc định nếu quiz chỉ có 1 câu rỗng; tổng số câu sau nhập tối đa 200.
   */
  async importIntoQuiz(
    user: AuthUser,
    quizId: string,
    dto: ImportQuestionsDto,
  ): Promise<QuizDetail> {
    this.policy.assertCanAuthor(user);
    const quiz = await this.findOwned(user, quizId);
    if (quiz.status !== 'DRAFT')
      throw new AppError(
        'VERSION_CONFLICT',
        'Quiz đã xuất bản; hãy tạo bản sửa.',
      );

    const preview = await this.previewImport(user, dto);
    this.assertNoImportErrors(preview);

    const replaceExisting =
      quiz.questions.length === 1 && this.isBlankQuestion(quiz.questions[0]);
    const currentCount = replaceExisting ? 0 : quiz.questions.length;
    if (currentCount + preview.questions.length > MAX_QUIZ_QUESTIONS)
      throw new AppError(
        'VALIDATION_FAILED',
        `Quiz tối đa ${MAX_QUIZ_QUESTIONS} câu hỏi (hiện có ${currentCount} câu, file thêm ${preview.questions.length} câu).`,
      );

    const updated = await this.repo.appendQuestions(
      quizId,
      preview.questions,
      replaceExisting,
    );
    if (!updated)
      throw new AppError(
        'VERSION_CONFLICT',
        'Quiz đã thay đổi trạng thái. Hãy tải lại trước khi nhập.',
      );
    return toQuizDetail(updated);
  }

  private assertNoImportErrors(preview: ImportQuestionsPreviewResponse): void {
    if (preview.errors.length === 0) return;
    throw new AppError(
      'VALIDATION_FAILED',
      `File có ${preview.errors.length} dòng lỗi. Hãy sửa toàn bộ lỗi trước khi nhập.`,
      preview.errors.map((err) => ({
        field: `row[${err.row}]`,
        message: err.message,
      })),
    );
  }

  private isBlankQuestion(question: {
    text: string;
    options: string[];
    correctIndex: number | null;
  }): boolean {
    return (
      !question.text.trim() &&
      question.options.every((opt) => !opt.trim()) &&
      question.correctIndex === null
    );
  }

  private decodeImportBuffer(contentBase64: string): Buffer {
    const clean = contentBase64.replace(/\s+/g, '');
    if (!clean)
      throw new AppError('VALIDATION_FAILED', 'File rỗng, không có dữ liệu.');
    const buffer = Buffer.from(clean, 'base64');
    if (buffer.byteLength === 0)
      throw new AppError('VALIDATION_FAILED', 'File rỗng, không có dữ liệu.');
    if (buffer.byteLength > MAX_IMPORT_FILE_BYTES)
      throw new AppError('VALIDATION_FAILED', 'File vượt quá giới hạn 2 MB.');
    return buffer;
  }

  private getFileExtension(fileName: string): string {
    const idx = fileName.lastIndexOf('.');
    return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
  }

  private stripExtension(fileName: string): string {
    const base = fileName.split(/[\\/]/).pop() ?? fileName;
    const idx = base.lastIndexOf('.');
    return (idx > 0 ? base.slice(0, idx) : base).trim();
  }

  private parseJsonRows(buffer: Buffer): {
    title?: string;
    rows: RawImportRow[];
  } {
    let rawText: string;
    try {
      rawText = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      throw new AppError(
        'VALIDATION_FAILED',
        'File JSON không đúng bảng mã UTF-8.',
      );
    }
    let data: unknown;
    try {
      data = JSON.parse(rawText.replace(/^\uFEFF/, ''));
    } catch {
      throw new AppError(
        'VALIDATION_FAILED',
        'File JSON sai cú pháp, không đọc được.',
      );
    }

    let title: string | undefined;
    let items: unknown;
    if (Array.isArray(data)) {
      items = data;
    } else if (data && typeof data === 'object') {
      const obj = data as Record<string, unknown>;
      if (typeof obj['title'] === 'string') title = obj['title'];
      items = obj['questions'];
    }
    if (!Array.isArray(items))
      throw new AppError(
        'VALIDATION_FAILED',
        'File JSON phải là mảng câu hỏi hoặc đối tượng có trường "questions".',
      );

    const rows: RawImportRow[] = items.map((item, idx) => {
      if (!item || typeof item !== 'object')
        return { row: idx + 1, type: '', text: '', options: [], correct: '' };
      const rec = item as Record<string, unknown>;
      const rawOpts = Array.isArray(rec['options'])
        ? rec['options'].map((o) =>
            o === null || o === undefined ? '' : String(o),
          )
        : [
            this.str(rec['optionA']),
            this.str(rec['optionB']),
            this.str(rec['optionC']),
            this.str(rec['optionD']),
          ];
      const correct =
        rec['correctAnswer'] !== undefined
          ? rec['correctAnswer']
          : rec['correctIndex'] !== undefined
            ? Number(rec['correctIndex']) + 1
            : rec['correct'];
      return {
        row: idx + 1,
        type: this.str(rec['type']),
        text: this.str(rec['text'] ?? rec['question']),
        options: rawOpts,
        correct: this.str(correct),
      };
    });
    return { title, rows };
  }

  private parseCsvRows(buffer: Buffer): RawImportRow[] {
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      throw new AppError(
        'VALIDATION_FAILED',
        'File CSV phải dùng bảng mã UTF-8.',
      );
    }
    const clean = text.replace(/^\uFEFF/, '');
    const parsedLines = this.parseCsvMatrix(clean);
    if (parsedLines.length === 0) return [];
    const headerRow = parsedLines[0];
    const colMap = this.resolveColumnMap(headerRow.cells);

    const rows: RawImportRow[] = [];
    for (let i = 1; i < parsedLines.length; i++) {
      const { rowNumber, cells } = parsedLines[i];
      if (cells.every((c) => !c.trim())) continue;
      rows.push(this.cellsToImportRow(rowNumber, cells, colMap));
    }
    return rows;
  }

  private async parseXlsxRows(buffer: Buffer): Promise<RawImportRow[]> {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw new AppError(
        'VALIDATION_FAILED',
        'Không đọc được file Excel (.xlsx). Hãy kiểm tra lại định dạng file.',
      );
    }
    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount === 0) return [];

    const headerCells = this.readWorksheetRow(sheet.getRow(1));
    const colMap = this.resolveColumnMap(headerCells);
    const rows: RawImportRow[] = [];

    for (let r = 2; r <= sheet.rowCount; r++) {
      const cells = this.readWorksheetRow(sheet.getRow(r));
      if (cells.every((c) => !c.trim())) continue;
      rows.push(this.cellsToImportRow(r, cells, colMap));
    }
    return rows;
  }

  private readWorksheetRow(row: ExcelJS.Row): string[] {
    const maxCol = Math.max(row.cellCount, 7);
    const out: string[] = [];
    for (let c = 1; c <= maxCol; c++) {
      out.push(this.cellToString(row.getCell(c).value));
    }
    return out;
  }

  private cellToString(value: ExcelJS.CellValue): string {
    if (value === null || value === undefined) return '';
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    )
      return String(value);
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'object') {
      if ('richText' in value && Array.isArray(value.richText))
        return value.richText.map((part) => part.text).join('');
      if ('text' in value && typeof value.text === 'string') return value.text;
      if ('result' in value && value.result !== undefined)
        return this.cellToString(value.result as ExcelJS.CellValue);
    }
    return String(value);
  }

  private parseCsvMatrix(
    input: string,
  ): Array<{ rowNumber: number; cells: string[] }> {
    const result: Array<{ rowNumber: number; cells: string[] }> = [];
    let cells: string[] = [];
    let current = '';
    let inQuotes = false;
    let rowStart = 1;
    let lineNum = 1;

    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (inQuotes) {
        if (ch === '"') {
          if (input[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          if (ch === '\n') lineNum++;
          current += ch;
        }
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        cells.push(current);
        current = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && input[i + 1] === '\n') i++;
        cells.push(current);
        result.push({ rowNumber: rowStart, cells });
        cells = [];
        current = '';
        lineNum++;
        rowStart = lineNum;
      } else {
        current += ch;
      }
    }

    if (current.length > 0 || cells.length > 0) {
      cells.push(current);
      result.push({ rowNumber: rowStart, cells });
    }
    return result;
  }

  private resolveColumnMap(headers: string[]): ColumnMap {
    const norm = headers.map((h) => this.normalizeHeader(h));
    const find = (aliases: string[]) =>
      norm.findIndex((h) => aliases.includes(h));

    const type = find(['type', 'loai cau', 'loai_cau', 'loaicau']);
    const text = find([
      'text',
      'question',
      'noi dung cau',
      'noi_dung_cau',
      'cau hoi',
    ]);
    const optionA = find([
      'optiona',
      'option a',
      'lua chon a',
      'lua_chon_a',
      'a',
    ]);
    const optionB = find([
      'optionb',
      'option b',
      'lua chon b',
      'lua_chon_b',
      'b',
    ]);
    const optionC = find([
      'optionc',
      'option c',
      'lua chon c',
      'lua_chon_c',
      'c',
    ]);
    const optionD = find([
      'optiond',
      'option d',
      'lua chon d',
      'lua_chon_d',
      'd',
    ]);
    const correct = find([
      'correctanswer',
      'correct answer',
      'correct',
      'dap an dung',
      'dap_an_dung',
      'dap an',
    ]);

    if (
      type < 0 ||
      text < 0 ||
      optionA < 0 ||
      optionB < 0 ||
      optionC < 0 ||
      optionD < 0 ||
      correct < 0
    ) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Thiếu cột tiêu đề bắt buộc. Cần đủ 7 cột: type, text, optionA, optionB, optionC, optionD, correctAnswer.',
      );
    }

    return { type, text, optionA, optionB, optionC, optionD, correct };
  }

  private normalizeHeader(header: string): string {
    return header
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }

  private cellsToImportRow(
    row: number,
    cells: string[],
    colMap: ColumnMap,
  ): RawImportRow {
    const get = (idx: number) => (cells[idx] ?? '').trim();
    return {
      row,
      type: get(colMap.type),
      text: get(colMap.text),
      options: [
        get(colMap.optionA),
        get(colMap.optionB),
        get(colMap.optionC),
        get(colMap.optionD),
      ],
      correct: get(colMap.correct),
    };
  }

  private validateImportRow(row: RawImportRow): {
    question?: QuestionInput;
    error?: ImportQuestionRowError;
  } {
    const normalizedType = row.type.trim().toUpperCase();
    if (!normalizedType)
      return {
        error: {
          row: row.row,
          message: `Dòng ${row.row}: thiếu loại câu (dùng SINGLE_CHOICE).`,
        },
      };
    if (
      normalizedType !== 'SINGLE_CHOICE' &&
      normalizedType !== '1_DAP_AN' &&
      normalizedType !== 'TRAC_NGHIEM_1_DAP_AN'
    )
      return {
        error: {
          row: row.row,
          message: `Dòng ${row.row}: loại câu "${row.type.trim()}" chưa được hỗ trợ (chỉ nhận SINGLE_CHOICE).`,
        },
      };

    const text = row.text.trim();
    if (!text)
      return {
        error: {
          row: row.row,
          message: `Dòng ${row.row}: thiếu nội dung câu hỏi.`,
        },
      };
    if (text.length > 500)
      return {
        error: {
          row: row.row,
          message: `Dòng ${row.row}: nội dung câu hỏi vượt quá 500 ký tự.`,
        },
      };

    if (row.options.length !== 4)
      return {
        error: {
          row: row.row,
          message: `Dòng ${row.row}: mỗi câu phải có đúng 4 lựa chọn.`,
        },
      };
    const letters = ['A', 'B', 'C', 'D'] as const;
    const cleanedOptions: string[] = [];
    for (let i = 0; i < 4; i++) {
      const opt = (row.options[i] ?? '').trim();
      if (!opt)
        return {
          error: {
            row: row.row,
            message: `Dòng ${row.row}: lựa chọn ${letters[i]} đang trống.`,
          },
        };
      if (opt.length > 200)
        return {
          error: {
            row: row.row,
            message: `Dòng ${row.row}: lựa chọn ${letters[i]} vượt quá 200 ký tự.`,
          },
        };
      cleanedOptions.push(opt);
    }

    const correctIndex = this.parseCorrectAnswer(row.correct);
    if (correctIndex === null)
      return {
        error: {
          row: row.row,
          message: row.correct.trim()
            ? `Dòng ${row.row}: đáp án đúng "${row.correct.trim()}" không hợp lệ (chỉ nhận A, B, C, D hoặc 1-4).`
            : `Dòng ${row.row}: thiếu đáp án đúng.`,
        },
      };

    return {
      question: {
        text,
        options: cleanedOptions as [string, string, string, string],
        correctIndex,
      },
    };
  }

  private parseCorrectAnswer(raw: string): number | null {
    const val = raw.trim().toUpperCase();
    const map: Record<string, number> = {
      A: 0,
      '1': 0,
      B: 1,
      '2': 1,
      C: 2,
      '3': 2,
      D: 3,
      '4': 3,
    };
    return val in map ? map[val] : null;
  }

  private str(value: unknown): string {
    return value === null || value === undefined ? '' : String(value).trim();
  }

  /** Mẫu đã làm: tìm quiz, không có thì 404, không phải chủ sở hữu thì 403. */
  private async findOwned(
    user: AuthUser,
    quizId: string,
  ): Promise<QuizWithQuestions> {
    const quiz = await this.repo.findById(quizId);
    if (!quiz) throw new AppError('QUIZ_NOT_FOUND', 'Không tìm thấy quiz.');
    this.policy.assertOwner(user, quiz);
    return quiz;
  }
}

interface RawImportRow {
  row: number;
  type: string;
  text: string;
  options: string[];
  correct: string;
}

interface ColumnMap {
  type: number;
  text: number;
  optionA: number;
  optionB: number;
  optionC: number;
  optionD: number;
  correct: number;
}
