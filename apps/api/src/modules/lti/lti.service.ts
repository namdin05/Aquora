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
import type { AuthUser } from '../../common/auth/auth-user';
import { AppError } from '../../common/errors/app-error';
import { EVENTS, type AssignmentClosedEvent } from '../../common/events';
import { ClockService } from '../../infrastructure/clock/clock.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { SupabaseAdminService } from '../../infrastructure/supabase/supabase-admin.service';

// Bản thử LTI 1.3 (SCRUM-349, nhánh spike, không merge main). Một hay nhiều Moodle cấu hình bằng biến môi trường;
// state, nonce, vé, phiên chọn bài giữ trong bộ nhớ; liên kết cột điểm ghi ra bucket Supabase Storage
// (LTI_STATE_BUCKET) hoặc tệp (LTI_STATE_FILE). Thiết kế đầy đủ: docs/research/lti-moodle.md mục 4; bảng kiểm
// id_token: mục 2.4; kết quả bản thử: mục 10.

export const LTI_CLAIM = 'https://purl.imsglobal.org/spec/lti/claim/';
export const LTI_AGS_CLAIM =
  'https://purl.imsglobal.org/spec/lti-ags/claim/endpoint';
export const LTI_AGS_SCOPE_SCORE =
  'https://purl.imsglobal.org/spec/lti-ags/scope/score';
export const LTI_DL_CLAIM = 'https://purl.imsglobal.org/spec/lti-dl/claim/';
const ROLE_INSTRUCTOR =
  'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor';

/** Hàm trả khoá công khai của một Moodle theo Public keyset URL (JWKS từ xa; test dùng JWKS cục bộ). */
export const LTI_PLATFORM_KEYS = Symbol('LTI_PLATFORM_KEYS');
export type PlatformKeysFn = (jwksUrl: string) => JWTVerifyGetKey;
/** fetch để gọi Moodle (token, Score); test thay bằng hàm giả. */
export const LTI_FETCH = Symbol('LTI_FETCH');

/** Hạn state và nonce từ bước login tới launch. */
const STATE_TTL_MS = 10 * 60_000;
/** Hạn vé một lần chuyển phiên sang web. */
const TICKET_TTL_MS = 60_000;
/** id_token của Moodle sống 60 giây (exp = iat + 60); cho lệch đồng hồ 60 giây. */
const CLOCK_TOLERANCE_S = 60;
const MAX_TOKEN_AGE_S = 120;
/** Hạn để giảng viên chọn bài trong hộp Deep Linking của Moodle. */
const DEEP_LINK_TTL_MS = 30 * 60_000;
/** Hạn của JWT LtiDeepLinkingResponse gửi về Moodle. */
const DEEP_LINK_RESPONSE_TTL_S = 300;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Tệp trong bucket LTI_STATE_BUCKET giữ liên kết cột điểm. */
const STATE_OBJECT = 'line-items.json';
/** Đánh dấu tài khoản Supabase do bản thử tạo từ Moodle, để xoá sau buổi demo (tools/lti-moodle/cleanup-lti-accounts.sql). */
export const LTI_CREATED_VIA = 'lti-moodle';

/** Một Moodle đã đăng ký Aquora (các giá trị ở "View configuration details" của tool trên Moodle). */
export interface LtiPlatform {
  /** Platform ID (`$CFG->wwwroot`). */
  issuer: string;
  clientId: string;
  deploymentId: string;
  authUrl: string;
  tokenUrl: string;
  jwksUrl: string;
}

export interface LtiConfig {
  platforms: LtiPlatform[];
  toolUrl: string;
  webUrl: string;
  keyId: string;
  privateKey: KeyObject;
  /** Tên miền email được ghép hoặc tạo tài khoản, gồm cả tên miền con (fit.hcmus.edu.vn thuộc hcmus.edu.vn). */
  emailDomains: string[];
  /** Tổ chức nhận người học tạo từ Moodle với vai trò Người học (trang Người học đòi vai trò trong tổ chức). */
  orgId?: string;
  stateFile?: string;
  stateBucket?: string;
}

/** Thông tin đã kiểm từ id_token; không giữ id_token gốc. */
export interface LtiLaunch {
  platform: LtiPlatform;
  sub: string;
  email: string | null;
  name: string | null;
  roles: string[];
  isInstructor: boolean;
  messageType: 'LtiResourceLinkRequest' | 'LtiDeepLinkingRequest';
  /** null khi là yêu cầu Deep Linking (chưa có hoạt động). */
  resourceLinkId: string | null;
  /** Chỉ có khi giảng viên bấm "Chọn nội dung" lúc thêm hoạt động trên Moodle. */
  deepLinking: LtiDeepLinkSettings | null;
  contextId: string | null;
  contextTitle: string | null;
  custom: Record<string, string>;
  /** Có khi Moodle bật dịch vụ AGS cho tool và hoạt động có cột điểm. */
  lineitem: string | null;
  agsScopes: string[];
}

/** deep_linking_settings của Moodle (LTI Deep Linking 2.0 mục 4.4.1), chỉ giữ phần bản thử dùng. */
export interface LtiDeepLinkSettings {
  returnUrl: string;
  /** Moodle gửi gì ở `data` thì trả nguyên lại (thường không gửi). */
  data: string | null;
}

/** Phiên chọn bài của giảng viên, giữ ở máy chủ tới khi gửi kết quả về Moodle. */
interface DeepLinkContext extends LtiDeepLinkSettings {
  platform: LtiPlatform;
  accountId: string;
  contextTitle: string | null;
  exp: number;
}

export interface DeepLinkInfo {
  /** Tên khoá học Moodle đang thêm hoạt động. */
  contextTitle: string | null;
}

/** Trang chọn bài tự gửi form POST `JWT` tới `returnUrl` (Moodle đọc trường tên JWT). */
export interface DeepLinkResponse {
  returnUrl: string;
  jwt: string;
}

interface TicketEntry {
  accountId: string;
  email: string;
  /** Đường dẫn trên web để mở sau khi nhận phiên. */
  path: string;
  /** Giao diện web cần chọn: giảng viên mở màn theo dõi bài, sinh viên mở trang làm bài. */
  mode: 'teacher' | 'learner';
}

/**
 * Kết quả đổi vé. Có Supabase (staging): `tokenHash` để web gọi `verifyOtp({ token_hash, type: 'email' })` lấy phiên
 * thật (báo cáo mục 4.4 phương án A). Không có Supabase mà bật AUTH_DEV_BYPASS (máy dev, Moodle Docker): `accountId`.
 */
export interface LtiTicketResult {
  path: string;
  mode: 'teacher' | 'learner';
  tokenHash?: string;
  accountId?: string;
}

/** Liên kết cột điểm của một bài giao: Moodle nào, lineitem nào, và `sub` Moodle của từng tài khoản đã mở hoạt động. */
interface LineItemLink {
  /** Platform ID; bản ghi cũ (một Moodle) không có thì hiểu là Moodle đầu tiên. */
  issuer?: string;
  clientId?: string;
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

/** Email thuộc một trong các tên miền (kể cả tên miền con): x@fit.hcmus.edu.vn thuộc hcmus.edu.vn, x@evilhcmus.edu.vn thì không. */
export function emailInDomains(email: string, domains: string[]): boolean {
  const at = email.lastIndexOf('@');
  if (at < 1) return false;
  const host = email.slice(at + 1).toLowerCase();
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

@Injectable()
export class LtiService {
  private readonly logger = new Logger(LtiService.name);
  private readonly pending = new Map<
    string,
    { nonce: string; exp: number; platform: LtiPlatform }
  >();
  private readonly tickets = new Map<string, TicketEntry & { exp: number }>();
  private readonly lineItems = new Map<string, LineItemLink>();
  private lineItemsLoaded: Promise<void> | null = null;
  private readonly deepLinks = new Map<string, DeepLinkContext>();
  private cachedConfig: LtiConfig | null | undefined;
  /** Token AGS theo từng Moodle (khoá: issuer + client_id). */
  private readonly agsTokens = new Map<
    string,
    { value: string; exp: number }
  >();

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly clock: ClockService,
    private readonly prisma: PrismaService,
    private readonly supabase: SupabaseAdminService,
    @Inject(LTI_PLATFORM_KEYS)
    private readonly platformKeys: PlatformKeysFn,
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
    const toolUrl = get('LTI_TOOL_URL');
    const keyId = get('LTI_KEY_ID');
    // Chưa có Moodle nào (LTI_PLATFORMS rỗng) vẫn là đã cấu hình: JWKS phải chạy trước để Moodle của khoa đăng ký công
    // cụ, rồi mới có Client ID gửi lại; launch từ Moodle chưa khai báo bị từ chối ở platformFor.
    const platforms = this.readPlatforms(get);
    if (!pem || !toolUrl || !keyId) return null;
    const webUrl =
      get('LTI_WEB_URL') ??
      String(get('WEB_ORIGIN') ?? 'http://localhost:3000')
        .split(',')[0]
        .trim();
    return {
      platforms,
      toolUrl,
      keyId,
      webUrl: webUrl.replace(/\/+$/, ''),
      // Biến môi trường một dòng: \n viết dạng chữ.
      privateKey: createPrivateKey(pem.replace(/\\n/g, '\n')),
      emailDomains: (get('LTI_EMAIL_DOMAINS') ?? 'hcmus.edu.vn')
        .split(',')
        .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
        .filter(Boolean),
      orgId: get('LTI_ORG_ID'),
      stateFile: get('LTI_STATE_FILE'),
      stateBucket: get('LTI_STATE_BUCKET'),
    };
  }

  /**
   * LTI_PLATFORMS (mảng JSON, mỗi phần tử một Moodle) cho bản song song trên Render: Moodle của khoa và Moodle Docker
   * dùng cùng lúc. Không đặt thì đọc một Moodle từ các biến LTI_PLATFORM_* như bản chạy trên máy.
   */
  private readPlatforms(get: (k: keyof Env) => string | undefined) {
    const raw = get('LTI_PLATFORMS');
    const keys = [
      'issuer',
      'clientId',
      'deploymentId',
      'authUrl',
      'tokenUrl',
      'jwksUrl',
    ] as const;
    let list: Partial<LtiPlatform>[];
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        list = Array.isArray(parsed) ? parsed : [parsed as LtiPlatform];
      } catch (e) {
        this.logger.error(
          `LTI_PLATFORMS không phải JSON hợp lệ: ${(e as Error).message}`,
        );
        return [];
      }
    } else {
      list = [
        {
          issuer: get('LTI_PLATFORM_ISSUER'),
          clientId: get('LTI_CLIENT_ID'),
          deploymentId: get('LTI_DEPLOYMENT_ID'),
          authUrl: get('LTI_PLATFORM_AUTH_URL'),
          tokenUrl: get('LTI_PLATFORM_TOKEN_URL'),
          jwksUrl: get('LTI_PLATFORM_JWKS_URL'),
        },
      ];
    }
    return (
      list
        // deploymentId thường là số ("View configuration details" hiện 1, 7…): nhận cả số lẫn chuỗi.
        .filter((p) =>
          keys.every(
            (k) =>
              (typeof p[k] === 'string' || typeof p[k] === 'number') &&
              String(p[k]) !== '',
          ),
        )
        .map((p) => ({
          ...(p as LtiPlatform),
          issuer: (p.issuer as string).replace(/\/+$/, ''),
          deploymentId: String(p.deploymentId),
        }))
    );
  }

  private platformFor(issuer: unknown, clientId?: unknown): LtiPlatform {
    const iss =
      typeof issuer === 'string' ? issuer.replace(/\/+$/, '') : undefined;
    const candidates = this.cfg.platforms.filter((p) => p.issuer === iss);
    if (!candidates.length)
      throw new AppError(
        'UNAUTHENTICATED',
        'Moodle này chưa được đăng ký với Aquora.',
      );
    if (clientId === undefined) return candidates[0];
    const found = candidates.find((p) => p.clientId === clientId);
    if (!found)
      throw new AppError(
        'UNAUTHENTICATED',
        'Client ID không khớp đăng ký của Aquora.',
      );
    return found;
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
    const platform = this.platformFor(str('iss'), str('client_id'));
    const deployment = str('lti_deployment_id');
    if (deployment && deployment !== platform.deploymentId)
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
      platform,
      exp: this.clock.now().getTime() + STATE_TTL_MS,
    });
    const messageHint = str('lti_message_hint');
    const q = new URLSearchParams({
      scope: 'openid',
      response_type: 'id_token',
      response_mode: 'form_post',
      prompt: 'none',
      client_id: platform.clientId,
      redirect_uri: cfg.toolUrl,
      login_hint: loginHint,
      state,
      nonce,
      ...(messageHint ? { lti_message_hint: messageHint } : {}),
    });
    return `${platform.authUrl}?${q}`;
  }

  /**
   * Kiểm id_token theo bảng kiểm mục 2.4 của báo cáo (LTI Security Framework 5.1.3, LTI Core 5.3). state dùng một
   * lần: xoá trước khi kiểm chữ ký, nên gửi lại cùng form (phát lại) luôn bị từ chối.
   */
  async verifyLaunch(idToken: string, state: string): Promise<LtiLaunch> {
    const cfg = this.cfg;
    const pending = state ? this.pending.get(state) : undefined;
    if (state) this.pending.delete(state);
    if (!pending || pending.exp < this.clock.now().getTime())
      throw new AppError(
        'UNAUTHENTICATED',
        'Phiên mở từ Moodle đã hết hạn hoặc đã dùng. Quay lại Moodle và bấm vào hoạt động lần nữa.',
      );
    if (!idToken)
      throw new AppError('UNAUTHENTICATED', 'Moodle không gửi id_token.');

    // Moodle của state (ghi lúc login), không lấy theo iss trong token chưa kiểm.
    const platform = pending.platform;
    let t: JWTPayload;
    try {
      ({ payload: t } = await jwtVerify(
        idToken,
        this.platformKeys(platform.jwksUrl),
        {
          algorithms: ['RS256'],
          issuer: platform.issuer,
          audience: platform.clientId,
          clockTolerance: CLOCK_TOLERANCE_S,
          maxTokenAge: MAX_TOKEN_AGE_S,
          currentDate: this.clock.now(),
          requiredClaims: ['exp', 'iat', 'nonce'],
        },
      ));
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
    if (t['azp'] !== undefined && t['azp'] !== platform.clientId)
      throw reject('azp khác client_id');
    if (t['nonce'] !== pending.nonce) throw reject('nonce không khớp');
    if (claim<string>('deployment_id') !== platform.deploymentId)
      throw reject('deployment_id khác đăng ký');
    if (claim<string>('version') !== '1.3.0')
      throw reject('version khác 1.3.0');
    const messageType = claim<string>('message_type');
    if (
      messageType !== 'LtiResourceLinkRequest' &&
      messageType !== 'LtiDeepLinkingRequest'
    )
      throw reject(`message_type ${String(messageType)}`);
    const target = claim<string>('target_link_uri');
    if (typeof target !== 'string' || !sameUrl(target, cfg.toolUrl))
      throw reject('target_link_uri không phải của Aquora');
    const roles = claim<unknown>('roles');
    if (!Array.isArray(roles)) throw reject('thiếu roles');
    // Mở hoạt động: bắt buộc resource_link.id (LTI Core 5.3.5). Deep Linking: bắt buộc deep_linking_settings với
    // deep_link_return_url và nhận loại ltiResourceLink (Deep Linking 2.0 mục 4.4.1); không có resource_link.
    let resourceLinkId: string | null = null;
    let deepLinking: LtiDeepLinkSettings | null = null;
    if (messageType === 'LtiResourceLinkRequest') {
      const link = claim<{ id?: string } | undefined>('resource_link');
      if (!link?.id) throw reject('thiếu resource_link.id');
      resourceLinkId = link.id;
    } else {
      const settings = t[`${LTI_DL_CLAIM}deep_linking_settings`] as
        | {
            deep_link_return_url?: unknown;
            accept_types?: unknown;
            data?: unknown;
          }
        | undefined;
      const returnUrl = settings?.deep_link_return_url;
      if (typeof returnUrl !== 'string' || !/^https?:\/\//.test(returnUrl))
        throw reject('thiếu deep_link_return_url');
      const accept = settings?.accept_types;
      if (Array.isArray(accept) && !accept.includes('ltiResourceLink'))
        throw reject('Moodle không nhận ltiResourceLink');
      deepLinking = {
        returnUrl,
        data: typeof settings?.data === 'string' ? settings.data : null,
      };
    }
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
      platform,
      sub: t.sub,
      email: typeof t['email'] === 'string' ? t['email'] : null,
      name: typeof t['name'] === 'string' ? t['name'] : null,
      roles: roles as string[],
      isInstructor: (roles as string[]).includes(ROLE_INSTRUCTOR),
      messageType,
      resourceLinkId,
      deepLinking,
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
   * POST /lti/launch — kiểm id_token, ghép hoặc tạo tài khoản theo email, nhớ lineitem cho sinh viên, tạo vé 60 giây
   * rồi trả URL trang /lti/launch của web (vé ở phần # nên không vào log máy chủ).
   */
  async handleLaunch(idToken: string, state: string): Promise<string> {
    const launch = await this.verifyLaunch(idToken, state);
    const account = await this.accountFor(launch);
    if (launch.deepLinking)
      return this.startDeepLink(launch, launch.deepLinking, account);
    // aquora_assignment theo hướng dẫn cho Moodle của khoa; assignment_id là tên cũ của bản chạy trên máy.
    const assignmentId =
      launch.custom['aquora_assignment'] ?? launch.custom['assignment_id'];
    if (!assignmentId || !UUID_RE.test(assignmentId))
      throw new AppError(
        'VALIDATION_FAILED',
        'Hoạt động Moodle chưa có tham số aquora_assignment=<mã bài giao> (Custom parameters), hoặc mã không đúng.',
      );

    if (launch.lineitem && !launch.isInstructor) {
      await this.loadLineItems();
      const link = this.lineItems.get(assignmentId) ?? {
        lineitem: launch.lineitem,
        users: {},
      };
      // Moodle có thể đổi URL cột điểm: giữ bản mới nhất.
      link.issuer = launch.platform.issuer;
      link.clientId = launch.platform.clientId;
      link.lineitem = launch.lineitem;
      link.users[account.accountId] = launch.sub;
      this.lineItems.set(assignmentId, link);
      await this.saveLineItems();
    }
    this.logger.log(
      `Launch LTI: ${launch.isInstructor ? 'giảng viên' : 'sinh viên'} sub=${launch.sub} → bài ${assignmentId}` +
        (launch.lineitem ? ' (có cột điểm AGS)' : ''),
    );

    return this.issueTicket({
      ...account,
      path: launch.isInstructor
        ? `/teacher/assignments/${assignmentId}`
        : `/learn/assignments/${assignmentId}`,
      mode: launch.isInstructor ? 'teacher' : 'learner',
    });
  }

  /**
   * Ghép tài khoản Aquora theo email Moodle (khớp nguyên văn, chữ thường; không gộp x@fit.hcmus.edu.vn với
   * x@hcmus.edu.vn vì có thể là hai người). Chỉ nhận email thuộc LTI_EMAIL_DOMAINS (mặc định hcmus.edu.vn và mọi tên miền
   * con). Chưa có tài khoản mà API có Supabase thì tạo người dùng Supabase đã xác minh email, đánh dấu
   * `created_via: lti-moodle` (trigger on_auth_user_created tạo dòng accounts cùng id).
   */
  private async accountFor(
    launch: LtiLaunch,
  ): Promise<{ accountId: string; email: string }> {
    if (!launch.email)
      throw new AppError(
        'UNAUTHENTICATED',
        "Moodle chưa chia sẻ email người dùng với Aquora. Liên hệ quản trị Moodle (Privacy: Share launcher's email).",
      );
    const email = launch.email.trim().toLowerCase();
    if (!emailInDomains(email, this.cfg.emailDomains))
      throw new AppError(
        'NOT_FOUND',
        `Bản thử chỉ nhận email thuộc ${this.cfg.emailDomains.join(', ')} (kể cả tên miền con).`,
      );
    const find = () =>
      this.prisma.db.account.findUnique({
        where: { email },
        select: { id: true, deletedAt: true },
      });
    let account = await find();
    let created = false;
    if (account?.deletedAt)
      throw new AppError(
        'NOT_FOUND',
        'Tài khoản Aquora trùng email Moodle của bạn đã bị xoá.',
      );
    if (!account) {
      if (!this.supabase.isConfigured)
        throw new AppError(
          'NOT_FOUND',
          'Chưa có tài khoản Aquora trùng email Moodle của bạn. Bản chạy trên máy chỉ ghép với tài khoản mẫu HCMUS.',
        );
      try {
        const id = await this.supabase.createUser({
          email,
          name: launch.name?.trim() || email.split('@')[0],
          emailConfirmed: true,
          metadata: {
            created_via: LTI_CREATED_VIA,
            lti_issuer: launch.platform.issuer,
          },
        });
        created = true;
        this.logger.log(
          `Tạo tài khoản từ Moodle ${launch.platform.issuer}: ${id}`,
        );
      } catch (e) {
        // Hai launch cùng lúc của cùng người: lần sau gặp "đã có email" thì đọc lại.
        this.logger.warn(`Không tạo được tài khoản: ${(e as Error).message}`);
      }
      account = await find();
      if (!account)
        throw new AppError(
          'NOT_FOUND',
          'Không tạo được tài khoản Aquora cho email Moodle của bạn. Thử lại sau.',
        );
    }
    if (!launch.isInstructor)
      await this.joinOrg(account.id, email, launch.name, created);
    return { accountId: account.id, email };
  }

  /**
   * Người học tạo từ Moodle là tài khoản Cá nhân, không mở được trang Người học (kể cả bài giao bằng link). Có LTI_ORG_ID
   * thì thêm vào tổ chức đó với vai trò Người học, trạng thái JOINED, và chọn làm tổ chức đang dùng. Chỉ cho tài khoản do
   * bản thử tạo (user_metadata.created_via = lti-moodle): tài khoản có sẵn trên staging giữ nguyên tổ chức, vai trò.
   * Giảng viên không được tự nâng quyền: phải có sẵn vai trò Giảng viên và là người giao bài.
   */
  private async joinOrg(
    accountId: string,
    email: string,
    name: string | null,
    created: boolean,
  ) {
    const orgId = this.cfg.orgId;
    if (!orgId || !this.supabase.isConfigured) return;
    const member = await this.prisma.db.orgMember.findUnique({
      where: { orgId_email: { orgId, email } },
      select: { id: true },
    });
    if (member) return;
    if (
      !created &&
      (await this.supabase.createdVia(accountId)) !== LTI_CREATED_VIA
    )
      return;
    const now = this.clock.now();
    await this.prisma.db.orgMember.upsert({
      where: { orgId_email: { orgId, email } },
      update: {},
      create: {
        orgId,
        email,
        name: name?.trim() || email.split('@')[0],
        role: 'LEARNER',
        status: 'JOINED',
        accountId,
        invitedAt: now,
        expiresAt: now,
        respondedAt: now,
      },
    });
    await this.prisma.db.account.updateMany({
      where: { id: accountId, activeOrgId: null },
      data: { activeOrgId: orgId },
    });
    this.logger.log(`Thêm ${accountId} vào tổ chức ${orgId} (Người học)`);
  }

  /**
   * Deep Linking (LTI Deep Linking 2.0): giảng viên bấm "Chọn nội dung" khi thêm hoạt động trên Moodle. Lưu phiên
   * chọn bài 30 phút ở máy chủ rồi mở trang /lti/deep-link của web bằng vé như launch thường. Chỉ vai trò Instructor.
   */
  private startDeepLink(
    launch: LtiLaunch,
    settings: LtiDeepLinkSettings,
    account: { accountId: string; email: string },
  ): string {
    if (!launch.isInstructor)
      throw new AppError(
        'ORG_ROLE_REQUIRED',
        'Chỉ giảng viên của khoá học mới chọn được bài Aquora cho hoạt động.',
      );
    this.sweep();
    const id = randomUUID();
    this.deepLinks.set(id, {
      ...settings,
      platform: launch.platform,
      accountId: account.accountId,
      contextTitle: launch.contextTitle,
      exp: this.clock.now().getTime() + DEEP_LINK_TTL_MS,
    });
    this.logger.log(
      `Deep Linking: giảng viên sub=${launch.sub} chọn bài cho khoá ${launch.contextTitle ?? launch.contextId ?? '?'}`,
    );
    return this.issueTicket({
      ...account,
      path: `/lti/deep-link?c=${id}`,
      mode: 'teacher',
    });
  }

  private issueTicket(result: TicketEntry): string {
    const ticket = randomBytes(32).toString('base64url');
    this.tickets.set(sha256(ticket), {
      ...result,
      exp: this.clock.now().getTime() + TICKET_TTL_MS,
    });
    return `${this.cfg.webUrl}/lti/launch#t=${ticket}`;
  }

  private deepLinkFor(id: string, user: AuthUser): DeepLinkContext {
    const ctx = this.deepLinks.get(id);
    if (
      !ctx ||
      ctx.exp < this.clock.now().getTime() ||
      ctx.accountId !== user.id
    )
      throw new AppError(
        'UNAUTHENTICATED',
        'Phiên chọn bài từ Moodle đã hết hạn hoặc đã dùng. Đóng hộp này rồi bấm "Chọn nội dung" lần nữa.',
      );
    return ctx;
  }

  /** GET /lti/deep-links/{id} — trang chọn bài hỏi tên khoá học Moodle; chỉ đúng giảng viên đã mở. */
  getDeepLink(id: string, user: AuthUser): DeepLinkInfo {
    return { contextTitle: this.deepLinkFor(id, user).contextTitle };
  }

  /**
   * POST /lti/deep-links/{id}/response — giảng viên chọn một bài giao đang mở của mình. Ký LtiDeepLinkingResponse
   * (Deep Linking 2.0 mục 4.5) bằng khoá của Aquora: một ltiResourceLink có custom `assignment_id` và cột điểm thang 10.
   * Moodle kiểm chữ ký qua JWKS của Aquora, điền sẵn tên, tham số và điểm tối đa vào form thêm hoạt động. Phiên chọn
   * bài dùng một lần.
   */
  async respondDeepLink(
    id: string,
    user: AuthUser,
    assignmentId: string,
  ): Promise<DeepLinkResponse> {
    const cfg = this.cfg;
    const ctx = this.deepLinkFor(id, user);
    if (typeof assignmentId !== 'string' || !UUID_RE.test(assignmentId))
      throw new AppError('VALIDATION_FAILED', 'Chọn một bài giao.');
    const assignment = await this.prisma.db.assignment.findUnique({
      where: { id: assignmentId },
      select: { ownerId: true, title: true, status: true },
    });
    if (!assignment)
      throw new AppError('ASSIGNMENT_NOT_FOUND', 'Không tìm thấy bài giao.');
    if (assignment.ownerId !== user.id)
      throw new AppError(
        'NOT_OWNER',
        'Chỉ chọn được bài do chính bạn giao trên Aquora.',
      );
    if (assignment.status !== 'OPEN')
      throw new AppError(
        'ASSIGNMENT_CLOSED',
        'Bài đã đóng. Mở lại bài trên Aquora hoặc chọn bài khác.',
      );
    this.deepLinks.delete(id);

    const now = Math.floor(this.clock.now().getTime() / 1000);
    const jwt = await new SignJWT({
      nonce: randomBytes(16).toString('base64url'),
      [`${LTI_CLAIM}deployment_id`]: ctx.platform.deploymentId,
      [`${LTI_CLAIM}message_type`]: 'LtiDeepLinkingResponse',
      [`${LTI_CLAIM}version`]: '1.3.0',
      [`${LTI_DL_CLAIM}content_items`]: [
        {
          type: 'ltiResourceLink',
          title: assignment.title,
          // Moodle chép vào mô tả hoạt động (content_item_to_form).
          text: 'Làm bài trên Aquora. Điểm thang 10 tự về sổ điểm khi giảng viên đóng bài.',
          url: cfg.toolUrl,
          custom: { aquora_assignment: assignmentId },
          // Moodle lấy scoreMaximum làm điểm tối đa của cột (content_item_to_form); gửi grade10 nên đặt 10.
          lineItem: {
            scoreMaximum: 10,
            label: assignment.title,
            resourceId: assignmentId,
          },
        },
      ],
      [`${LTI_DL_CLAIM}msg`]: `Đã chọn bài Aquora "${assignment.title}".`,
      ...(ctx.data ? { [`${LTI_DL_CLAIM}data`]: ctx.data } : {}),
    })
      .setProtectedHeader({ alg: 'RS256', kid: cfg.keyId, typ: 'JWT' })
      .setIssuer(ctx.platform.clientId)
      .setAudience(ctx.platform.issuer)
      .setIssuedAt(now)
      .setExpirationTime(now + DEEP_LINK_RESPONSE_TTL_S)
      .setJti(randomUUID())
      .sign(cfg.privateKey);
    this.logger.log(
      `Deep Linking: gửi bài ${assignmentId} về Moodle (${ctx.contextTitle ?? '?'})`,
    );
    return { returnUrl: ctx.returnUrl, jwt };
  }

  /**
   * POST /lti/tickets/redeem — đổi vé một lần (60 giây). Có Supabase: gọi `generateLink` magiclink lúc đổi vé (không
   * gọi lúc launch: hai launch gần nhau làm link trước mất hiệu lực, mục 10.2), chỉ cho tài khoản đã ghép nên không tạo
   * người dùng lạ; trả `token_hash` để web `verifyOtp`. Không gửi email. Không có Supabase mà bật AUTH_DEV_BYPASS (máy
   * dev): trả id tài khoản cho header X-Dev-Account-Id.
   */
  async redeem(ticket: string): Promise<LtiTicketResult> {
    const key = sha256(ticket ?? '');
    const entry = this.tickets.get(key);
    this.tickets.delete(key);
    if (!entry || entry.exp < this.clock.now().getTime())
      throw new AppError(
        'UNAUTHENTICATED',
        'Vé mở bài từ Moodle đã hết hạn hoặc đã dùng. Quay lại Moodle và mở lại hoạt động.',
      );
    const result = { path: entry.path, mode: entry.mode };
    if (this.supabase.isConfigured)
      return {
        ...result,
        tokenHash: await this.supabase.magicLinkTokenHash(entry.email),
      };
    if (this.config.get('AUTH_DEV_BYPASS', { infer: true }) === 'true')
      return { ...result, accountId: entry.accountId };
    throw new AppError(
      'AUTH_NOT_CONFIGURED',
      'API chưa cấu hình Supabase (SUPABASE_URL, SUPABASE_SECRET_KEY) để chuyển phiên từ Moodle.',
    );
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
    const cfg = this.cachedConfigOrNull();
    if (!cfg) return [];
    await this.loadLineItems();
    const link = this.lineItems.get(assignmentId);
    if (!link) return [];
    const platform =
      cfg.platforms.find(
        (p) =>
          p.issuer === link.issuer &&
          (!link.clientId || p.clientId === link.clientId),
      ) ?? (link.issuer ? undefined : cfg.platforms[0]);
    if (!platform) {
      this.logger.warn(
        `Bài ${assignmentId} gắn với Moodle ${link.issuer} không còn trong cấu hình LTI.`,
      );
      return [];
    }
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
    const token = await this.getAgsToken(platform);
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
  private async getAgsToken(platform: LtiPlatform): Promise<string> {
    const cfg = this.cfg;
    const cacheKey = `${platform.issuer} ${platform.clientId}`;
    const nowMs = this.clock.now().getTime();
    const cached = this.agsTokens.get(cacheKey);
    if (cached && cached.exp > nowMs + 30_000) return cached.value;
    const now = Math.floor(nowMs / 1000);
    const assertion = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: cfg.keyId, typ: 'JWT' })
      .setIssuer(platform.clientId)
      .setSubject(platform.clientId)
      .setAudience(platform.tokenUrl)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .setJti(randomUUID())
      .sign(cfg.privateKey);
    const res = await this.fetchFn(platform.tokenUrl, {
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
    this.agsTokens.set(cacheKey, {
      value: json.access_token,
      exp: nowMs + (json.expires_in ?? 3600) * 1000,
    });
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
    for (const [k, v] of this.deepLinks)
      if (v.exp < now) this.deepLinks.delete(k);
  }

  /**
   * Nạp liên kết cột điểm một lần: từ bucket LTI_STATE_BUCKET của Supabase Storage (Render: đĩa mất khi ngủ hay deploy
   * lại) hoặc từ tệp LTI_STATE_FILE (máy dev). Lỗi chỉ ghi log: thiếu liên kết thì đóng bài không gửi điểm.
   */
  private loadLineItems(): Promise<void> {
    this.lineItemsLoaded ??= this.readLineItems().then(
      (data) => {
        for (const [k, v] of Object.entries(data ?? {}))
          if (!this.lineItems.has(k)) this.lineItems.set(k, v);
      },
      (e: Error) =>
        this.logger.warn(`Không đọc được liên kết cột điểm: ${e.message}`),
    );
    return this.lineItemsLoaded;
  }

  private async readLineItems(): Promise<Record<string, LineItemLink> | null> {
    const { stateBucket, stateFile } = this.cfg;
    if (stateBucket) {
      const { data, error } = await this.supabase
        .bucket(stateBucket)
        .download(STATE_OBJECT);
      if (error) {
        // Lần đầu chưa có tệp.
        this.logger.log(
          `Chưa có ${stateBucket}/${STATE_OBJECT}: ${error.message}`,
        );
        return null;
      }
      return data ? (JSON.parse(await data.text()) as never) : null;
    }
    if (stateFile && existsSync(stateFile))
      return JSON.parse(readFileSync(stateFile, 'utf8')) as never;
    return null;
  }

  private async saveLineItems() {
    const { stateBucket, stateFile } = this.cfg;
    const json = JSON.stringify(Object.fromEntries(this.lineItems), null, 2);
    try {
      if (stateBucket) {
        const { error } = await this.supabase
          .bucket(stateBucket)
          .upload(STATE_OBJECT, Buffer.from(json), {
            contentType: 'application/json',
            upsert: true,
          });
        if (error) throw new Error(error.message);
      } else if (stateFile) writeFileSync(stateFile, json);
    } catch (e) {
      this.logger.warn(
        `Không ghi được liên kết cột điểm: ${(e as Error).message}`,
      );
    }
  }
}
