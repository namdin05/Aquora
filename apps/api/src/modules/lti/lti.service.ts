import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  randomUUID,
  type KeyObject,
} from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  jwtVerify,
  SignJWT,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import {
  gradeAnswer,
  isGradedType,
  questionTypeOf,
  type AnswerValue,
  type AnyQuestionSnapshot,
} from '@aquora/contracts';
import type { Env } from '../../config/env.validation';
import { AppError } from '../../common/errors/app-error';
import { EVENTS, type AssignmentClosedEvent } from '../../common/events';
import { ClockService } from '../../infrastructure/clock/clock.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

// Bản thử LTI 1.3 (SCRUM-349, nhánh spike, không merge main). Một Moodle cấu hình bằng biến môi trường; state, nonce,
// vé và liên kết cột điểm giữ trong bộ nhớ (liên kết cột điểm ghi thêm ra LTI_STATE_FILE nếu đặt). Thiết kế đầy đủ:
// docs/research/lti-moodle.md mục 4; bảng kiểm id_token: mục 2.4.

export const LTI_CLAIM = 'https://purl.imsglobal.org/spec/lti/claim/';
export const LTI_AGS_CLAIM =
  'https://purl.imsglobal.org/spec/lti-ags/claim/endpoint';
export const LTI_AGS_SCOPE_SCORE =
  'https://purl.imsglobal.org/spec/lti-ags/scope/score';
const ROLE_INSTRUCTOR =
  'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor';

/** Khoá công khai của Moodle để kiểm chữ ký id_token (JWKS từ xa; test dùng JWKS cục bộ). */
export const LTI_PLATFORM_KEYS = Symbol('LTI_PLATFORM_KEYS');
/** fetch để gọi Moodle (token, Score); test thay bằng hàm giả. */
export const LTI_FETCH = Symbol('LTI_FETCH');

/** Hạn state và nonce từ bước login tới launch. */
const STATE_TTL_MS = 10 * 60_000;
/** Hạn vé một lần chuyển phiên sang web. */
const TICKET_TTL_MS = 60_000;
/** id_token của Moodle sống 60 giây (exp = iat + 60); cho lệch đồng hồ 60 giây. */
const CLOCK_TOLERANCE_S = 60;
const MAX_TOKEN_AGE_S = 120;

export interface LtiConfig {
  issuer: string;
  clientId: string;
  deploymentId: string;
  authUrl: string;
  tokenUrl: string;
  toolUrl: string;
  webUrl: string;
  keyId: string;
  privateKey: KeyObject;
  stateFile?: string;
}

/** Thông tin đã kiểm từ id_token; không giữ id_token gốc. */
export interface LtiLaunch {
  sub: string;
  email: string | null;
  name: string | null;
  roles: string[];
  isInstructor: boolean;
  resourceLinkId: string;
  contextId: string | null;
  contextTitle: string | null;
  custom: Record<string, string>;
  /** Có khi Moodle bật dịch vụ AGS cho tool và hoạt động có cột điểm. */
  lineitem: string | null;
  agsScopes: string[];
}

export interface LtiTicketResult {
  accountId: string;
  /** Đường dẫn trên web để mở sau khi nhận phiên. */
  path: string;
  /** Giao diện web cần chọn: giảng viên mở màn theo dõi bài, sinh viên mở trang làm bài. */
  mode: 'teacher' | 'learner';
}

/** Liên kết cột điểm của một bài giao: lineitem trên Moodle và `sub` Moodle của từng tài khoản đã mở hoạt động. */
interface LineItemLink {
  lineitem: string;
  users: Record<string, string>;
}

export interface ScorePushResult {
  accountId: string;
  grade10: number;
  status: number | 'ERROR';
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const round2 = (n: number) => Math.round(n * 100) / 100;

const sameUrl = (a: string, b: string) =>
  a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

@Injectable()
export class LtiService {
  private readonly logger = new Logger(LtiService.name);
  private readonly pending = new Map<string, { nonce: string; exp: number }>();
  private readonly tickets = new Map<
    string,
    LtiTicketResult & { exp: number }
  >();
  private readonly lineItems = new Map<string, LineItemLink>();
  private cachedConfig: LtiConfig | null | undefined;
  private agsToken: { value: string; exp: number } | null = null;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly clock: ClockService,
    private readonly prisma: PrismaService,
    @Inject(LTI_PLATFORM_KEYS)
    private readonly platformKeys: JWTVerifyGetKey | null,
    @Inject(LTI_FETCH) private readonly fetchFn: FetchFn,
  ) {}

  /** Cấu hình từ biến môi trường; thiếu biến thì 503 (API vẫn chạy bình thường cho phần còn lại). */
  private get cfg(): LtiConfig {
    if (this.cachedConfig === undefined) this.cachedConfig = this.readConfig();
    if (!this.cachedConfig)
      throw new AppError(
        'AUTH_NOT_CONFIGURED',
        'API chưa cấu hình LTI (tools/lti-moodle/README.md).',
      );
    return this.cachedConfig;
  }

  private readConfig(): LtiConfig | null {
    const get = (k: keyof Env) =>
      this.config.get(k, { infer: true }) as string | undefined;
    const pem = get('LTI_PRIVATE_KEY');
    const values = {
      issuer: get('LTI_PLATFORM_ISSUER'),
      clientId: get('LTI_CLIENT_ID'),
      deploymentId: get('LTI_DEPLOYMENT_ID'),
      authUrl: get('LTI_PLATFORM_AUTH_URL'),
      tokenUrl: get('LTI_PLATFORM_TOKEN_URL'),
      toolUrl: get('LTI_TOOL_URL'),
      keyId: get('LTI_KEY_ID'),
    };
    if (!pem || Object.values(values).some((v) => !v)) return null;
    const webUrl =
      get('LTI_WEB_URL') ??
      String(get('WEB_ORIGIN') ?? 'http://localhost:3000')
        .split(',')[0]
        .trim();
    const config: LtiConfig = {
      ...(values as Omit<LtiConfig, 'privateKey' | 'webUrl'>),
      webUrl: webUrl.replace(/\/+$/, ''),
      // Biến môi trường một dòng: \n viết dạng chữ.
      privateKey: createPrivateKey(pem.replace(/\\n/g, '\n')),
      stateFile: get('LTI_STATE_FILE'),
    };
    this.loadLineItems(config.stateFile);
    return config;
  }

  /** GET /lti/jwks — khoá công khai của Aquora; Moodle dùng để kiểm client_assertion khi cấp token AGS. */
  jwks() {
    const { privateKey, keyId } = this.cfg;
    const jwk = createPublicKey(privateKey).export({ format: 'jwk' });
    return { keys: [{ ...jwk, kid: keyId, alg: 'RS256', use: 'sig' }] };
  }

  /**
   * GET|POST /lti/login — OIDC do bên thứ ba khởi tạo (LTI Core 1.3 mục 5.1.1). Kiểm `iss`, `client_id`,
   * `lti_deployment_id`, `target_link_uri`; sinh state và nonce, lưu ở máy chủ 10 phút; trả URL chuyển tới
   * Authentication request URL của Moodle.
   */
  buildAuthRedirect(p: Record<string, unknown>): string {
    const cfg = this.cfg;
    const str = (k: string) =>
      typeof p[k] === 'string' ? (p[k] as string) : undefined;
    if (str('iss') !== cfg.issuer)
      throw new AppError(
        'UNAUTHENTICATED',
        'Moodle này chưa được đăng ký với Aquora.',
      );
    if (str('client_id') && str('client_id') !== cfg.clientId)
      throw new AppError(
        'UNAUTHENTICATED',
        'Client ID không khớp đăng ký của Aquora.',
      );
    const deployment = str('lti_deployment_id');
    if (deployment && deployment !== cfg.deploymentId)
      throw new AppError(
        'UNAUTHENTICATED',
        'Deployment ID không khớp đăng ký của Aquora.',
      );
    const loginHint = str('login_hint');
    const target = str('target_link_uri');
    if (!loginHint || !target)
      throw new AppError(
        'VALIDATION_FAILED',
        'Yêu cầu đăng nhập từ Moodle thiếu login_hint hoặc target_link_uri.',
      );
    if (!sameUrl(target, cfg.toolUrl))
      throw new AppError(
        'UNAUTHENTICATED',
        'target_link_uri không phải địa chỉ của Aquora.',
      );

    this.sweep();
    const state = randomUUID();
    const nonce = randomBytes(16).toString('base64url');
    this.pending.set(state, {
      nonce,
      exp: this.clock.now().getTime() + STATE_TTL_MS,
    });
    const messageHint = str('lti_message_hint');
    const q = new URLSearchParams({
      scope: 'openid',
      response_type: 'id_token',
      response_mode: 'form_post',
      prompt: 'none',
      client_id: cfg.clientId,
      redirect_uri: cfg.toolUrl,
      login_hint: loginHint,
      state,
      nonce,
      ...(messageHint ? { lti_message_hint: messageHint } : {}),
    });
    return `${cfg.authUrl}?${q}`;
  }

  /**
   * Kiểm id_token theo bảng kiểm mục 2.4 của báo cáo (LTI Security Framework 5.1.3, LTI Core 5.3). state dùng một
   * lần: xoá trước khi kiểm chữ ký, nên gửi lại cùng form (phát lại) luôn bị từ chối.
   */
  async verifyLaunch(idToken: string, state: string): Promise<LtiLaunch> {
    const cfg = this.cfg;
    if (!this.platformKeys)
      throw new AppError(
        'AUTH_NOT_CONFIGURED',
        'API chưa cấu hình LTI_PLATFORM_JWKS_URL.',
      );
    const pending = state ? this.pending.get(state) : undefined;
    if (state) this.pending.delete(state);
    if (!pending || pending.exp < this.clock.now().getTime())
      throw new AppError(
        'UNAUTHENTICATED',
        'Phiên mở từ Moodle đã hết hạn hoặc đã dùng. Quay lại Moodle và bấm vào hoạt động lần nữa.',
      );
    if (!idToken)
      throw new AppError('UNAUTHENTICATED', 'Moodle không gửi id_token.');

    let t: JWTPayload;
    try {
      ({ payload: t } = await jwtVerify(idToken, this.platformKeys, {
        algorithms: ['RS256'],
        issuer: cfg.issuer,
        audience: cfg.clientId,
        clockTolerance: CLOCK_TOLERANCE_S,
        maxTokenAge: MAX_TOKEN_AGE_S,
        currentDate: this.clock.now(),
        requiredClaims: ['exp', 'iat', 'nonce'],
      }));
    } catch (e) {
      this.logger.warn(`id_token bị từ chối: ${(e as Error).message}`);
      throw new AppError(
        'UNAUTHENTICATED',
        'Thông tin mở từ Moodle không hợp lệ hoặc đã hết hạn.',
      );
    }

    const reject = (why: string) => {
      this.logger.warn(`id_token bị từ chối: ${why}`);
      return new AppError(
        'UNAUTHENTICATED',
        'Thông tin mở từ Moodle không hợp lệ.',
      );
    };
    const claim = <T>(name: string) => t[`${LTI_CLAIM}${name}`] as T;
    if (Array.isArray(t.aud) && t.aud.length > 1 && !t['azp'])
      throw reject('nhiều aud mà thiếu azp');
    if (t['azp'] !== undefined && t['azp'] !== cfg.clientId)
      throw reject('azp khác client_id');
    if (t['nonce'] !== pending.nonce) throw reject('nonce không khớp');
    if (claim<string>('deployment_id') !== cfg.deploymentId)
      throw reject('deployment_id khác đăng ký');
    if (claim<string>('version') !== '1.3.0')
      throw reject('version khác 1.3.0');
    const messageType = claim<string>('message_type');
    if (messageType === 'LtiDeepLinkingRequest')
      throw new AppError(
        'VALIDATION_FAILED',
        'Bản thử chưa hỗ trợ chọn quiz trong Moodle (Deep Linking). Thêm tham số assignment_id cho hoạt động.',
      );
    if (messageType !== 'LtiResourceLinkRequest')
      throw reject(`message_type ${String(messageType)}`);
    const target = claim<string>('target_link_uri');
    if (typeof target !== 'string' || !sameUrl(target, cfg.toolUrl))
      throw reject('target_link_uri không phải của Aquora');
    const roles = claim<unknown>('roles');
    if (!Array.isArray(roles)) throw reject('thiếu roles');
    const link = claim<{ id?: string } | undefined>('resource_link');
    if (!link?.id) throw reject('thiếu resource_link.id');
    if (typeof t.sub !== 'string' || !t.sub)
      throw new AppError(
        'UNAUTHENTICATED',
        'Moodle mở Aquora ở chế độ ẩn danh. Đăng nhập Moodle rồi mở lại hoạt động.',
      );

    const context = claim<{ id?: string; title?: string } | undefined>(
      'context',
    );
    const ags = t[LTI_AGS_CLAIM] as
      { lineitem?: string; scope?: string[] } | undefined;
    const rawCustom = claim<Record<string, unknown> | undefined>('custom');
    return {
      sub: t.sub,
      email: typeof t['email'] === 'string' ? t['email'] : null,
      name: typeof t['name'] === 'string' ? t['name'] : null,
      roles: roles as string[],
      isInstructor: (roles as string[]).includes(ROLE_INSTRUCTOR),
      resourceLinkId: link.id,
      contextId: context?.id ?? null,
      contextTitle: context?.title ?? null,
      custom: Object.fromEntries(
        Object.entries(rawCustom ?? {}).map(([k, v]) => [k, String(v)]),
      ),
      lineitem: typeof ags?.lineitem === 'string' ? ags.lineitem : null,
      agsScopes: Array.isArray(ags?.scope) ? ags.scope : [],
    };
  }

  /**
   * POST /lti/launch — kiểm id_token, ghép tài khoản theo email (bản thử), nhớ lineitem cho sinh viên, tạo vé 60 giây
   * rồi trả URL trang /lti/launch của web (vé ở phần # nên không vào log máy chủ).
   */
  async handleLaunch(idToken: string, state: string): Promise<string> {
    const launch = await this.verifyLaunch(idToken, state);
    if (!launch.email)
      throw new AppError(
        'UNAUTHENTICATED',
        "Moodle chưa chia sẻ email người dùng với Aquora. Liên hệ quản trị Moodle (Privacy: Share launcher's email).",
      );
    const account = await this.prisma.db.account.findUnique({
      where: { email: launch.email.trim().toLowerCase() },
      select: { id: true, deletedAt: true },
    });
    if (!account || account.deletedAt)
      throw new AppError(
        'NOT_FOUND',
        'Chưa có tài khoản Aquora trùng email Moodle của bạn. Bản thử chỉ ghép với tài khoản mẫu HCMUS.',
      );
    const assignmentId = launch.custom['assignment_id'];
    if (!assignmentId)
      throw new AppError(
        'VALIDATION_FAILED',
        'Hoạt động Moodle chưa có tham số assignment_id (Custom parameters).',
      );

    if (launch.lineitem && !launch.isInstructor) {
      const link = this.lineItems.get(assignmentId) ?? {
        lineitem: launch.lineitem,
        users: {},
      };
      // Moodle có thể đổi URL cột điểm: giữ bản mới nhất.
      link.lineitem = launch.lineitem;
      link.users[account.id] = launch.sub;
      this.lineItems.set(assignmentId, link);
      this.saveLineItems();
    }
    this.logger.log(
      `Launch LTI: ${launch.isInstructor ? 'giảng viên' : 'sinh viên'} sub=${launch.sub} → bài ${assignmentId}` +
        (launch.lineitem ? ' (có cột điểm AGS)' : ''),
    );

    const ticket = randomBytes(32).toString('base64url');
    this.tickets.set(sha256(ticket), {
      accountId: account.id,
      path: launch.isInstructor
        ? `/teacher/assignments/${assignmentId}`
        : `/learn/assignments/${assignmentId}`,
      mode: launch.isInstructor ? 'teacher' : 'learner',
      exp: this.clock.now().getTime() + TICKET_TTL_MS,
    });
    return `${this.cfg.webUrl}/lti/launch#t=${ticket}`;
  }

  /**
   * POST /lti/tickets/redeem — chỉ bản thử: đổi vé một lần lấy id tài khoản cho chế độ AUTH_DEV_BYPASS của web.
   * Bản thật trả phiên Supabase (generateLink + verifyOtp, báo cáo mục 4.4).
   */
  redeem(ticket: string): LtiTicketResult {
    const key = sha256(ticket ?? '');
    const entry = this.tickets.get(key);
    this.tickets.delete(key);
    if (!entry || entry.exp < this.clock.now().getTime())
      throw new AppError(
        'UNAUTHENTICATED',
        'Vé mở bài từ Moodle đã hết hạn hoặc đã dùng. Quay lại Moodle và mở lại hoạt động.',
      );
    return { accountId: entry.accountId, path: entry.path, mode: entry.mode };
  }

  /**
   * Bài đóng (RB-16: kết quả công bố từ lúc này) → gửi Score `grade10` thang 10 về cột điểm Moodle cho từng sinh viên
   * đã mở hoạt động từ Moodle. Lỗi chỉ ghi log; bản thật dùng outbox và gửi lại (báo cáo mục 4.5).
   */
  @OnEvent(EVENTS.assignmentClosed, { async: true, promisify: true })
  async onAssignmentClosed(e: AssignmentClosedEvent): Promise<void> {
    try {
      await this.pushScores(e.assignmentId);
    } catch (err) {
      this.logger.error(
        `Gửi điểm về Moodle thất bại cho bài ${e.assignmentId}: ${(err as Error).message}`,
      );
    }
  }

  async pushScores(assignmentId: string): Promise<ScorePushResult[]> {
    // Đọc cấu hình trước: lần đầu đọc cũng nạp liên kết cột điểm từ LTI_STATE_FILE.
    if (!this.cachedConfigOrNull()) return [];
    const link = this.lineItems.get(assignmentId);
    if (!link) return [];
    const assignment = await this.prisma.db.assignment.findUnique({
      where: { id: assignmentId },
      select: {
        questions: true,
        attempts: {
          where: {
            status: { in: ['SUBMITTED', 'AUTO_CLOSED'] },
            accountId: { in: Object.keys(link.users) },
          },
          select: { accountId: true, answers: true },
        },
      },
    });
    if (!assignment) return [];
    const questions = assignment.questions as unknown as AnyQuestionSnapshot[];
    const graded = questions.filter((q) => isGradedType(questionTypeOf(q)));
    const token = await this.getAgsToken();
    const results: ScorePushResult[] = [];
    for (const attempt of assignment.attempts) {
      const answers = new Map(
        attempt.answers.map((v) => [
          v.questionIndex,
          (v.response as AnswerValue | null) ??
            (v.choice === null ? null : { choice: v.choice }),
        ]),
      );
      const correct = questions.filter(
        (q, i) =>
          isGradedType(questionTypeOf(q)) &&
          gradeAnswer(q, answers.get(i)) === 'CORRECT',
      ).length;
      // Như gradebook.mapper.ts: số câu đúng / số câu được chấm × 10, làm tròn 2 chữ số.
      const grade10 = graded.length
        ? round2((correct / graded.length) * 10)
        : 0;
      const url = new URL(link.lineitem);
      url.pathname = `${url.pathname.replace(/\/+$/, '')}/scores`;
      const body = {
        userId: link.users[attempt.accountId],
        scoreGiven: grade10,
        scoreMaximum: 10,
        activityProgress: 'Completed',
        gradingProgress: 'FullyGraded',
        timestamp: this.clock.now().toISOString(),
      };
      try {
        const res = await this.fetchFn(url.toString(), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/vnd.ims.lis.v1.score+json',
          },
          body: JSON.stringify(body),
        });
        if (!res.ok)
          this.logger.warn(
            `Moodle trả ${res.status} khi nhận điểm: ${(await res.text()).slice(0, 300)}`,
          );
        results.push({
          accountId: attempt.accountId,
          grade10,
          status: res.status,
        });
      } catch (err) {
        this.logger.warn(`Không gửi được điểm: ${(err as Error).message}`);
        results.push({
          accountId: attempt.accountId,
          grade10,
          status: 'ERROR',
        });
      }
    }
    this.logger.log(
      `Đã gửi ${results.length} điểm về Moodle cho bài ${assignmentId}: ${results
        .map((r) => `${r.grade10}/10 → ${r.status}`)
        .join(', ')}`,
    );
    return results;
  }

  /** Access token AGS theo client credentials + client_assertion ký bằng khoá của Aquora (Security Framework 4.1). */
  private async getAgsToken(): Promise<string> {
    const cfg = this.cfg;
    const nowMs = this.clock.now().getTime();
    if (this.agsToken && this.agsToken.exp > nowMs + 30_000)
      return this.agsToken.value;
    const now = Math.floor(nowMs / 1000);
    const assertion = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: cfg.keyId, typ: 'JWT' })
      .setIssuer(cfg.clientId)
      .setSubject(cfg.clientId)
      .setAudience(cfg.tokenUrl)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .setJti(randomUUID())
      .sign(cfg.privateKey);
    const res = await this.fetchFn(cfg.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_assertion_type:
          'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: assertion,
        scope: LTI_AGS_SCOPE_SCORE,
      }).toString(),
    });
    const text = await res.text();
    if (!res.ok)
      throw new Error(
        `Moodle từ chối cấp token AGS (${res.status}): ${text.slice(0, 300)}`,
      );
    const json = JSON.parse(text) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!json.access_token)
      throw new Error('Phản hồi token của Moodle không có access_token.');
    this.agsToken = {
      value: json.access_token,
      exp: nowMs + (json.expires_in ?? 3600) * 1000,
    };
    return json.access_token;
  }

  private cachedConfigOrNull(): LtiConfig | null {
    try {
      return this.cfg;
    } catch {
      return null;
    }
  }

  private sweep() {
    const now = this.clock.now().getTime();
    for (const [k, v] of this.pending) if (v.exp < now) this.pending.delete(k);
    for (const [k, v] of this.tickets) if (v.exp < now) this.tickets.delete(k);
  }

  private loadLineItems(file?: string) {
    if (!file || !existsSync(file)) return;
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as Record<
        string,
        LineItemLink
      >;
      for (const [k, v] of Object.entries(data)) this.lineItems.set(k, v);
    } catch (e) {
      this.logger.warn(`Không đọc được ${file}: ${(e as Error).message}`);
    }
  }

  private saveLineItems() {
    const file = this.cachedConfig?.stateFile;
    if (!file) return;
    try {
      writeFileSync(
        file,
        JSON.stringify(Object.fromEntries(this.lineItems), null, 2),
      );
    } catch (e) {
      this.logger.warn(`Không ghi được ${file}: ${(e as Error).message}`);
    }
  }
}
