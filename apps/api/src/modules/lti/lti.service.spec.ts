import { generateKeyPairSync } from 'node:crypto';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWK,
  SignJWT,
  type CryptoKey,
  type JWTVerifyGetKey,
} from 'jose';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.validation';
import { AppError } from '../../common/errors/app-error';
import type { ClockService } from '../../infrastructure/clock/clock.service';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { SupabaseAdminService } from '../../infrastructure/supabase/supabase-admin.service';
import type { AuthUser } from '../../common/auth/auth-user';
import {
  LTI_AGS_CLAIM,
  LTI_CLAIM,
  LTI_DL_CLAIM,
  emailInDomains,
  LtiService,
} from './lti.service';

// Bản thử LTI (SCRUM-349): kiểm id_token theo bảng kiểm mục 2.4 của docs/research/lti-moodle.md, mỗi điều kiện sai
// một test. Token giả ký bằng cặp khoá sinh trong test; Moodle giả là JWKS cục bộ.

const ISSUER = 'http://localhost:8000';
const CLIENT_ID = 'aquora-client';
const DEPLOYMENT_ID = '1';
const TOOL_URL = 'http://localhost:3333/api/v1/lti/launch';
const NOW = new Date('2026-12-15T02:00:00.000Z');
const NOW_S = Math.floor(NOW.getTime() / 1000);
const MINH = '0b000000-0000-4000-8000-000000000003';
const ASSIGNMENT = '0d000000-0000-4000-8000-0000000000aa';
const HA = '0b000000-0000-4000-8000-000000000001';
const RETURN_URL = `${ISSUER}/mod/lti/contentitem_return.php?course=2&id=1&sesskey=abc`;
const ROLE_INSTRUCTOR =
  'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor';

const toolKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const toolPem = toolKey.privateKey
  .export({ format: 'pem', type: 'pkcs8' })
  .toString();

const ENV: Partial<Record<keyof Env, string>> = {
  LTI_PLATFORM_ISSUER: ISSUER,
  LTI_CLIENT_ID: CLIENT_ID,
  LTI_DEPLOYMENT_ID: DEPLOYMENT_ID,
  LTI_PLATFORM_AUTH_URL: `${ISSUER}/mod/lti/auth.php`,
  LTI_PLATFORM_TOKEN_URL: `${ISSUER}/mod/lti/token.php`,
  LTI_PLATFORM_JWKS_URL: `${ISSUER}/mod/lti/certs.php`,
  LTI_TOOL_URL: TOOL_URL,
  // Biến môi trường một dòng: \n dạng chữ.
  LTI_PRIVATE_KEY: toolPem.replace(/\n/g, '\\n'),
  LTI_KEY_ID: 'aquora-test-1',
  WEB_ORIGIN: 'http://localhost:3000',
  // Mặc định như máy dev: không Supabase, đổi vé lấy id tài khoản.
  AUTH_DEV_BYPASS: 'true',
};

let platformKey: CryptoKey;
let otherKey: CryptoKey;
let platformJwks: JWTVerifyGetKey;
let platform2Key: CryptoKey;
let platform2Jwks: JWTVerifyGetKey;

/** Moodle thứ hai (Moodle của khoa) khai báo cùng Moodle Docker qua LTI_PLATFORMS. */
const PLATFORM2 = {
  issuer: 'https://courses.fit.hcmus.edu.vn',
  clientId: 'fit-client',
  deploymentId: '7',
  authUrl: 'https://courses.fit.hcmus.edu.vn/mod/lti/auth.php',
  tokenUrl: 'https://courses.fit.hcmus.edu.vn/mod/lti/token.php',
  jwksUrl: 'https://courses.fit.hcmus.edu.vn/mod/lti/certs.php',
};

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  platformKey = pair.privateKey;
  otherKey = (await generateKeyPair('RS256')).privateKey;
  const pair2 = await generateKeyPair('RS256');
  platform2Key = pair2.privateKey;
  platform2Jwks = createLocalJWKSet({
    keys: [
      {
        ...(await exportJWK(pair2.publicKey)),
        kid: 'fit-1',
        alg: 'RS256',
      },
    ],
  });
  platformJwks = createLocalJWKSet({
    keys: [
      {
        ...(await exportJWK(pair.publicKey)),
        kid: 'moodle-1',
        alg: 'RS256',
      },
    ],
  });
});

function makeService(
  opts: {
    now?: () => Date;
    fetchFn?: jest.Mock;
    account?: { id: string; deletedAt: Date | null } | null;
    /** Mỗi lần tra tài khoản trả lần lượt các giá trị (tạo tài khoản rồi đọc lại). */
    accounts?: Array<{ id: string; deletedAt: Date | null } | null>;
    assignment?: unknown;
    env?: Partial<Record<keyof Env, string>>;
    /** Có Supabase (staging): tạo tài khoản, generateLink, Storage. */
    supabase?: boolean;
    stored?: string;
    createdVia?: string;
    member?: unknown;
  } = {},
) {
  let now = opts.now ?? (() => NOW);
  const clock = { now: () => now() } as ClockService;
  const env = { ...ENV, ...opts.env };
  const config = {
    get: (k: keyof Env) => env[k],
  } as unknown as ConfigService<Env, true>;
  const findAccount = jest.fn();
  for (const a of opts.accounts ?? []) findAccount.mockResolvedValueOnce(a);
  findAccount.mockResolvedValue(
    opts.account === undefined ? { id: MINH, deletedAt: null } : opts.account,
  );
  const bucket = {
    upload: jest.fn().mockResolvedValue({ error: null }),
    download: jest
      .fn()
      .mockResolvedValue(
        opts.stored
          ? { data: new Blob([opts.stored]), error: null }
          : { data: null, error: { message: 'Object not found' } },
      ),
  };
  const supabase = {
    isConfigured: Boolean(opts.supabase),
    createUser: jest.fn().mockResolvedValue(MINH),
    magicLinkTokenHash: jest.fn().mockResolvedValue('hash-1'),
    createdVia: jest.fn().mockResolvedValue(opts.createdVia ?? null),
    bucket: jest.fn().mockReturnValue(bucket),
  };
  const prisma = {
    db: {
      account: {
        findUnique: findAccount,
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      orgMember: {
        findUnique: jest.fn().mockResolvedValue(opts.member ?? null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      assignment: {
        findUnique: jest.fn().mockResolvedValue(opts.assignment ?? null),
      },
    },
  } as unknown as PrismaService;
  const fetchFn = opts.fetchFn ?? jest.fn();
  const keysFor = jest.fn((url: string) =>
    url === PLATFORM2.jwksUrl ? platform2Jwks : platformJwks,
  );
  const service = new LtiService(
    config,
    clock,
    prisma,
    supabase as unknown as SupabaseAdminService,
    keysFor,
    fetchFn,
  );
  return {
    service,
    prisma,
    supabase,
    bucket,
    findAccount,
    keysFor,
    fetchFn,
    setNow: (d: Date) => {
      now = () => d;
    },
  };
}

/** Chạy bước login như Moodle, lấy state và nonce từ URL chuyển hướng. */
function login(service: LtiService) {
  const url = new URL(
    service.buildAuthRedirect({
      iss: ISSUER,
      client_id: CLIENT_ID,
      lti_deployment_id: DEPLOYMENT_ID,
      login_hint: '5',
      target_link_uri: TOOL_URL,
      lti_message_hint: '{"cmid":2}',
    }),
  );
  return {
    url,
    state: url.searchParams.get('state')!,
    nonce: url.searchParams.get('nonce')!,
  };
}

type Claims = Record<string, unknown>;

function claims(nonce: string, overrides: Claims = {}): Claims {
  return {
    nonce,
    sub: '5',
    email: 'minh.tran@hcmus.edu.vn',
    name: 'Trần Minh',
    [`${LTI_CLAIM}message_type`]: 'LtiResourceLinkRequest',
    [`${LTI_CLAIM}version`]: '1.3.0',
    [`${LTI_CLAIM}deployment_id`]: DEPLOYMENT_ID,
    [`${LTI_CLAIM}target_link_uri`]: TOOL_URL,
    [`${LTI_CLAIM}resource_link`]: { id: '2', title: 'Bài Aquora' },
    [`${LTI_CLAIM}context`]: {
      id: '2',
      label: 'CSC10004',
      title: 'Cấu trúc dữ liệu và giải thuật',
    },
    [`${LTI_CLAIM}roles`]: [
      'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner',
    ],
    [`${LTI_CLAIM}custom`]: { assignment_id: ASSIGNMENT },
    [LTI_AGS_CLAIM]: {
      scope: ['https://purl.imsglobal.org/spec/lti-ags/scope/score'],
      lineitem: `${ISSUER}/mod/lti/services.php/2/lineitems/7/lineitem?type_id=1`,
    },
    ...overrides,
  };
}

async function sign(
  body: Claims,
  o: {
    iss?: string;
    aud?: string | string[];
    iat?: number;
    exp?: number;
    key?: CryptoKey;
    kid?: string;
  } = {},
) {
  const iat = o.iat ?? NOW_S;
  return new SignJWT(
    Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)),
  )
    .setProtectedHeader({ alg: 'RS256', kid: o.kid ?? 'moodle-1' })
    .setIssuer(o.iss ?? ISSUER)
    .setAudience(o.aud ?? CLIENT_ID)
    .setIssuedAt(iat)
    .setExpirationTime(o.exp ?? iat + 60)
    .sign(o.key ?? platformKey);
}

async function expectRejected(p: Promise<unknown>, code = 'UNAUTHENTICATED') {
  await expect(p).rejects.toBeInstanceOf(AppError);
  await expect(p).rejects.toMatchObject({ code });
}

describe('LtiService.buildAuthRedirect (OIDC login)', () => {
  it('chuyển tới auth.php của Moodle với state, nonce và tham số OIDC', () => {
    const { service } = makeService();
    const { url, state, nonce } = login(service);
    expect(`${url.origin}${url.pathname}`).toBe(`${ISSUER}/mod/lti/auth.php`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      scope: 'openid',
      response_type: 'id_token',
      response_mode: 'form_post',
      prompt: 'none',
      client_id: CLIENT_ID,
      redirect_uri: TOOL_URL,
      login_hint: '5',
      lti_message_hint: '{"cmid":2}',
    });
    expect(state).toBeTruthy();
    expect(nonce).toBeTruthy();
  });

  it.each([
    ['iss lạ', { iss: 'http://moodle.khac' }],
    ['client_id lạ', { client_id: 'khac' }],
    ['deployment lạ', { lti_deployment_id: '99' }],
    ['target_link_uri ngoài Aquora', { target_link_uri: 'http://evil/launch' }],
  ])('từ chối %s', (_, override) => {
    const { service } = makeService();
    expect(() =>
      service.buildAuthRedirect({
        iss: ISSUER,
        client_id: CLIENT_ID,
        login_hint: '5',
        target_link_uri: TOOL_URL,
        ...override,
      }),
    ).toThrow(AppError);
  });

  it('thiếu login_hint thì VALIDATION_FAILED', () => {
    const { service } = makeService();
    expect(() =>
      service.buildAuthRedirect({ iss: ISSUER, target_link_uri: TOOL_URL }),
    ).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
  });
});

describe('LtiService.verifyLaunch (bảng kiểm id_token, mục 2.4)', () => {
  it('token đúng: trả sub, email, vai trò, custom, lineitem', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    const launch = await service.verifyLaunch(await sign(claims(nonce)), state);
    expect(launch).toMatchObject({
      sub: '5',
      email: 'minh.tran@hcmus.edu.vn',
      isInstructor: false,
      resourceLinkId: '2',
      contextTitle: 'Cấu trúc dữ liệu và giải thuật',
      custom: { assignment_id: ASSIGNMENT },
      lineitem: expect.stringContaining('/lineitems/7/lineitem'),
    });
  });

  it('nhận vai trò Instructor', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    const launch = await service.verifyLaunch(
      await sign(
        claims(nonce, {
          [`${LTI_CLAIM}roles`]: [
            'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor',
          ],
        }),
      ),
      state,
    );
    expect(launch.isInstructor).toBe(true);
  });

  it('chấp nhận aud dạng mảng có azp đúng', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expect(
      service.verifyLaunch(
        await sign(claims(nonce, { azp: CLIENT_ID }), {
          aud: [CLIENT_ID, 'khac'],
        }),
        state,
      ),
    ).resolves.toMatchObject({ sub: '5' });
  });

  it('chữ ký bằng khoá khác (cùng kid) bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(await sign(claims(nonce), { key: otherKey }), state),
    );
  });

  it('kid không có trong JWKS của Moodle bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(await sign(claims(nonce), { kid: 'la' }), state),
    );
  });

  it('token không phải JWT bị từ chối', async () => {
    const { service } = makeService();
    const { state } = login(service);
    await expectRejected(service.verifyLaunch('khong-phai-jwt', state));
  });

  it('sai iss bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(
        await sign(claims(nonce), { iss: 'http://moodle.khac' }),
        state,
      ),
    );
  });

  it('sai aud bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(
        await sign(claims(nonce), { aud: 'tool-khac' }),
        state,
      ),
    );
  });

  it('nhiều aud mà thiếu azp bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(
        await sign(claims(nonce), { aud: [CLIENT_ID, 'khac'] }),
        state,
      ),
    );
  });

  it('azp khác client_id bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(await sign(claims(nonce, { azp: 'khac' })), state),
    );
  });

  it('hết hạn (quá 60 giây cho phép lệch) bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(
        await sign(claims(nonce), { iat: NOW_S - 200, exp: NOW_S - 140 }),
        state,
      ),
    );
  });

  it('hết hạn nhưng trong 60 giây lệch đồng hồ vẫn nhận', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expect(
      service.verifyLaunch(
        await sign(claims(nonce), { iat: NOW_S - 90, exp: NOW_S - 30 }),
        state,
      ),
    ).resolves.toBeDefined();
  });

  it('iat ở tương lai xa bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(
        await sign(claims(nonce), { iat: NOW_S + 600, exp: NOW_S + 660 }),
        state,
      ),
    );
  });

  it('nonce không khớp bị từ chối', async () => {
    const { service } = makeService();
    const { state } = login(service);
    await expectRejected(
      service.verifyLaunch(await sign(claims('nonce-khac')), state),
    );
  });

  it('thiếu nonce bị từ chối', async () => {
    const { service } = makeService();
    const { state } = login(service);
    await expectRejected(
      service.verifyLaunch(
        await sign(claims('x', { nonce: undefined })),
        state,
      ),
    );
  });

  it('state không do Aquora cấp bị từ chối', async () => {
    const { service } = makeService();
    const { nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(await sign(claims(nonce)), 'state-la'),
    );
  });

  it('phát lại cùng id_token và state lần hai bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    const token = await sign(claims(nonce));
    await service.verifyLaunch(token, state);
    await expectRejected(service.verifyLaunch(token, state));
  });

  it('state quá 10 phút bị từ chối', async () => {
    const { service, setNow } = makeService();
    const { state, nonce } = login(service);
    const later = new Date(NOW.getTime() + 11 * 60_000);
    setNow(later);
    await expectRejected(
      service.verifyLaunch(
        await sign(claims(nonce), { iat: Math.floor(later.getTime() / 1000) }),
        state,
      ),
    );
  });

  it('id_token rỗng bị từ chối', async () => {
    const { service } = makeService();
    const { state } = login(service);
    await expectRejected(service.verifyLaunch('', state));
  });

  it.each([
    ['sai deployment_id', { [`${LTI_CLAIM}deployment_id`]: '99' }],
    ['thiếu deployment_id', { [`${LTI_CLAIM}deployment_id`]: undefined }],
    ['version khác 1.3.0', { [`${LTI_CLAIM}version`]: '1.1' }],
    [
      'message_type lạ',
      { [`${LTI_CLAIM}message_type`]: 'LtiSubmissionReviewRequest' },
    ],
    [
      'target_link_uri ngoài Aquora',
      { [`${LTI_CLAIM}target_link_uri`]: 'http://evil/launch' },
    ],
    ['thiếu roles', { [`${LTI_CLAIM}roles`]: undefined }],
    ['thiếu resource_link', { [`${LTI_CLAIM}resource_link`]: undefined }],
    ['thiếu sub (ẩn danh)', { sub: undefined }],
  ])('%s bị từ chối', async (_, override) => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(await sign(claims(nonce, override)), state),
    );
  });
});

describe('LtiService.handleLaunch và redeem (chuyển phiên sang web)', () => {
  it('sinh viên: vé một lần mở trang làm bài, dùng lần hai bị từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    const to = await service.handleLaunch(await sign(claims(nonce)), state);
    expect(to).toMatch(/^http:\/\/localhost:3000\/lti\/launch#t=/);
    const ticket = new URLSearchParams(new URL(to).hash.slice(1)).get('t')!;
    expect(await service.redeem(ticket)).toEqual({
      accountId: MINH,
      path: `/learn/assignments/${ASSIGNMENT}`,
      mode: 'learner',
    });
    await expectRejected(service.redeem(ticket));
  });

  it('vé quá 60 giây bị từ chối', async () => {
    const { service, setNow } = makeService();
    const { state, nonce } = login(service);
    const to = await service.handleLaunch(await sign(claims(nonce)), state);
    const ticket = new URLSearchParams(new URL(to).hash.slice(1)).get('t')!;
    setNow(new Date(NOW.getTime() + 61_000));
    await expectRejected(service.redeem(ticket));
  });

  it('không có tài khoản trùng email thì NOT_FOUND', async () => {
    const { service } = makeService({ account: null });
    const { state, nonce } = login(service);
    await expectRejected(
      service.handleLaunch(await sign(claims(nonce)), state),
      'NOT_FOUND',
    );
  });

  it('Moodle không chia sẻ email thì từ chối', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.handleLaunch(
        await sign(claims(nonce, { email: undefined })),
        state,
      ),
    );
  });

  it('hoạt động thiếu assignment_id thì VALIDATION_FAILED', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.handleLaunch(
        await sign(claims(nonce, { [`${LTI_CLAIM}custom`]: {} })),
        state,
      ),
      'VALIDATION_FAILED',
    );
  });
});

describe('LtiService.pushScores (AGS)', () => {
  const questions = [0, 1, 2, 3].map((i) => ({
    type: 'SINGLE_CHOICE',
    text: `Câu ${i + 1}`,
    options: ['A', 'B', 'C', 'D'],
    correctIndex: 0,
    timeLimitSec: 20,
  }));

  it('đóng bài: xin token bằng client_assertion, gửi grade10 thang 10 cho sinh viên đã mở từ Moodle', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ access_token: 'tok', expires_in: 3600 }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response('', { status: 200 }));
    const { service } = makeService({
      fetchFn,
      assignment: {
        questions,
        attempts: [
          {
            accountId: MINH,
            // 3/4 câu đúng → 7,5
            answers: [
              { questionIndex: 0, choice: 0, response: null },
              { questionIndex: 1, choice: 0, response: null },
              { questionIndex: 2, choice: 0, response: null },
              { questionIndex: 3, choice: 2, response: null },
            ],
          },
        ],
      },
    });
    const { state, nonce } = login(service);
    await service.handleLaunch(await sign(claims(nonce)), state);

    const results = await service.pushScores(ASSIGNMENT);
    expect(results).toEqual([{ accountId: MINH, grade10: 7.5, status: 200 }]);

    const [tokenUrl, tokenInit] = fetchFn.mock.calls[0];
    expect(tokenUrl).toBe(`${ISSUER}/mod/lti/token.php`);
    const form = new URLSearchParams(tokenInit.body as string);
    expect(form.get('grant_type')).toBe('client_credentials');
    expect(form.get('client_assertion_type')).toBe(
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    );
    const assertion = JSON.parse(
      Buffer.from(
        form.get('client_assertion')!.split('.')[1],
        'base64url',
      ).toString(),
    );
    expect(assertion).toMatchObject({
      iss: CLIENT_ID,
      sub: CLIENT_ID,
      aud: `${ISSUER}/mod/lti/token.php`,
    });

    const [scoreUrl, scoreInit] = fetchFn.mock.calls[1];
    expect(scoreUrl).toBe(
      `${ISSUER}/mod/lti/services.php/2/lineitems/7/lineitem/scores?type_id=1`,
    );
    expect(scoreInit.headers).toMatchObject({
      Authorization: 'Bearer tok',
      'Content-Type': 'application/vnd.ims.lis.v1.score+json',
    });
    expect(JSON.parse(scoreInit.body as string)).toEqual({
      userId: '5',
      scoreGiven: 7.5,
      scoreMaximum: 10,
      activityProgress: 'Completed',
      gradingProgress: 'FullyGraded',
      timestamp: NOW.toISOString(),
    });
  });

  it('bài chưa có ai mở từ Moodle thì không gọi Moodle', async () => {
    const { service, fetchFn } = makeService();
    expect(await service.pushScores(ASSIGNMENT)).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('JWKS của Aquora chỉ có khoá công khai, đúng kid', () => {
    const { service } = makeService();
    const { keys } = service.jwks();
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatchObject({
      kty: 'RSA',
      kid: 'aquora-test-1',
      alg: 'RS256',
      use: 'sig',
    });
    expect(keys[0]).not.toHaveProperty('d');
  });
});

describe('LtiService Deep Linking (giảng viên chọn bài trong Moodle)', () => {
  /** id_token LtiDeepLinkingRequest như Moodle 5.3 gửi khi bấm "Chọn nội dung". */
  function dlClaims(nonce: string, overrides: Claims = {}): Claims {
    return claims(nonce, {
      sub: '3',
      email: 'ha.nt@hcmus.edu.vn',
      name: 'Nguyễn Thu Hà',
      [`${LTI_CLAIM}message_type`]: 'LtiDeepLinkingRequest',
      [`${LTI_CLAIM}resource_link`]: undefined,
      [`${LTI_CLAIM}custom`]: undefined,
      [LTI_AGS_CLAIM]: undefined,
      [`${LTI_CLAIM}roles`]: [ROLE_INSTRUCTOR],
      [`${LTI_DL_CLAIM}deep_linking_settings`]: {
        deep_link_return_url: RETURN_URL,
        accept_types: ['ltiResourceLink'],
        accept_presentation_document_targets: ['frame', 'iframe', 'window'],
        accept_multiple: false,
      },
      ...overrides,
    });
  }

  const ha = { id: HA } as AuthUser;
  const openAssignment = {
    ownerId: HA,
    title: 'Kiểm tra giữa kỳ CSC10004',
    status: 'OPEN',
  };

  /** Chạy login → launch Deep Linking → đổi vé; trả id phiên chọn bài. */
  async function startDeepLink(
    service: LtiService,
    overrides: Claims = {},
  ): Promise<string> {
    const { state, nonce } = login(service);
    const to = await service.handleLaunch(
      await sign(dlClaims(nonce, overrides)),
      state,
    );
    const ticket = new URLSearchParams(new URL(to).hash.slice(1)).get('t')!;
    const r = await service.redeem(ticket);
    expect(r.mode).toBe('teacher');
    expect(r.accountId).toBe(HA);
    const m = /^\/lti\/deep-link\?c=([0-9a-f-]{36})$/.exec(r.path);
    expect(m).not.toBeNull();
    return m![1];
  }

  it('verifyLaunch nhận LtiDeepLinkingRequest không có resource_link', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    const launch = await service.verifyLaunch(
      await sign(dlClaims(nonce)),
      state,
    );
    expect(launch).toMatchObject({
      messageType: 'LtiDeepLinkingRequest',
      resourceLinkId: null,
      isInstructor: true,
      deepLinking: { returnUrl: RETURN_URL, data: null },
    });
  });

  it.each<[string, Claims]>([
    [
      'thiếu deep_linking_settings',
      { [`${LTI_DL_CLAIM}deep_linking_settings`]: undefined },
    ],
    [
      'thiếu deep_link_return_url',
      {
        [`${LTI_DL_CLAIM}deep_linking_settings`]: {
          accept_types: ['ltiResourceLink'],
        },
      },
    ],
    [
      'deep_link_return_url không phải http(s)',
      {
        [`${LTI_DL_CLAIM}deep_linking_settings`]: {
          deep_link_return_url: 'javascript:alert(1)',
          accept_types: ['ltiResourceLink'],
        },
      },
    ],
    [
      'Moodle không nhận ltiResourceLink',
      {
        [`${LTI_DL_CLAIM}deep_linking_settings`]: {
          deep_link_return_url: RETURN_URL,
          accept_types: ['file'],
        },
      },
    ],
  ])('%s bị từ chối', async (_, override) => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.verifyLaunch(await sign(dlClaims(nonce, override)), state),
    );
  });

  it('sinh viên gửi LtiDeepLinkingRequest thì bị từ chối', async () => {
    const { service } = makeService({ account: { id: MINH, deletedAt: null } });
    const { state, nonce } = login(service);
    await expectRejected(
      service.handleLaunch(
        await sign(
          dlClaims(nonce, {
            [`${LTI_CLAIM}roles`]: [
              'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner',
            ],
          }),
        ),
        state,
      ),
      'ORG_ROLE_REQUIRED',
    );
  });

  it('chọn bài: ký LtiDeepLinkingResponse mà Moodle kiểm được bằng JWKS của Aquora', async () => {
    const { service } = makeService({
      account: { id: HA, deletedAt: null },
      assignment: openAssignment,
    });
    const id = await startDeepLink(service, {
      [`${LTI_DL_CLAIM}deep_linking_settings`]: {
        deep_link_return_url: RETURN_URL,
        accept_types: ['ltiResourceLink'],
        data: 'moodle-opaque',
      },
    });
    expect(service.getDeepLink(id, ha)).toEqual({
      contextTitle: 'Cấu trúc dữ liệu và giải thuật',
    });

    const { returnUrl, jwt } = await service.respondDeepLink(
      id,
      ha,
      ASSIGNMENT,
    );
    expect(returnUrl).toBe(RETURN_URL);
    const { jwtVerify } = await import('jose');
    const { payload, protectedHeader } = await jwtVerify(
      jwt,
      createLocalJWKSet(service.jwks() as { keys: JWK[] }),
      { issuer: CLIENT_ID, audience: ISSUER, currentDate: NOW },
    );
    expect(protectedHeader).toMatchObject({
      alg: 'RS256',
      kid: 'aquora-test-1',
    });
    expect(payload.exp! - payload.iat!).toBe(300);
    expect(typeof payload['nonce']).toBe('string');
    expect(payload).toMatchObject({
      [`${LTI_CLAIM}message_type`]: 'LtiDeepLinkingResponse',
      [`${LTI_CLAIM}version`]: '1.3.0',
      [`${LTI_CLAIM}deployment_id`]: DEPLOYMENT_ID,
      [`${LTI_DL_CLAIM}data`]: 'moodle-opaque',
      [`${LTI_DL_CLAIM}content_items`]: [
        {
          type: 'ltiResourceLink',
          title: 'Kiểm tra giữa kỳ CSC10004',
          url: TOOL_URL,
          custom: { aquora_assignment: ASSIGNMENT },
          lineItem: { scoreMaximum: 10, resourceId: ASSIGNMENT },
        },
      ],
    });
  });

  it('phiên chọn bài dùng một lần', async () => {
    const { service } = makeService({
      account: { id: HA, deletedAt: null },
      assignment: openAssignment,
    });
    const id = await startDeepLink(service);
    await service.respondDeepLink(id, ha, ASSIGNMENT);
    await expectRejected(service.respondDeepLink(id, ha, ASSIGNMENT));
  });

  it('phiên chọn bài quá 30 phút bị từ chối', async () => {
    const { service, setNow } = makeService({
      account: { id: HA, deletedAt: null },
      assignment: openAssignment,
    });
    const id = await startDeepLink(service);
    setNow(new Date(NOW.getTime() + 30 * 60_000 + 1));
    expect(() => service.getDeepLink(id, ha)).toThrow(AppError);
    await expectRejected(service.respondDeepLink(id, ha, ASSIGNMENT));
  });

  it('tài khoản khác không dùng được phiên chọn bài của giảng viên', async () => {
    const { service } = makeService({
      account: { id: HA, deletedAt: null },
      assignment: openAssignment,
    });
    const id = await startDeepLink(service);
    const other = { id: MINH } as AuthUser;
    expect(() => service.getDeepLink(id, other)).toThrow(AppError);
    await expectRejected(service.respondDeepLink(id, other, ASSIGNMENT));
    // Phiên vẫn còn cho đúng giảng viên.
    await expect(
      service.respondDeepLink(id, ha, ASSIGNMENT),
    ).resolves.toHaveProperty('jwt');
  });

  it.each<[string, unknown, string, string]>([
    [
      'assignmentId không phải UUID',
      openAssignment,
      'abc',
      'VALIDATION_FAILED',
    ],
    ['bài không tồn tại', null, ASSIGNMENT, 'ASSIGNMENT_NOT_FOUND'],
    [
      'bài của giảng viên khác',
      { ...openAssignment, ownerId: MINH },
      ASSIGNMENT,
      'NOT_OWNER',
    ],
    [
      'bài đã đóng',
      { ...openAssignment, status: 'CLOSED' },
      ASSIGNMENT,
      'ASSIGNMENT_CLOSED',
    ],
  ])('%s thì %s', async (_, assignment, assignmentId, code) => {
    const { service } = makeService({
      account: { id: HA, deletedAt: null },
      assignment,
    });
    const id = await startDeepLink(service);
    await expectRejected(service.respondDeepLink(id, ha, assignmentId), code);
    // Lỗi chọn bài không đốt phiên: chọn lại bài khác vẫn được.
    expect(service.getDeepLink(id, ha)).toHaveProperty('contextTitle');
  });
});

describe('LtiService trên staging (phiên Supabase thật, email HCMUS, nhiều Moodle)', () => {
  const ticketOf = (to: string) =>
    new URLSearchParams(new URL(to).hash.slice(1)).get('t')!;

  it('tài khoản đã có: đổi vé gọi generateLink lúc đổi vé, trả token_hash, không trả id tài khoản', async () => {
    const { service, supabase } = makeService({
      supabase: true,
      env: { AUTH_DEV_BYPASS: undefined },
    });
    const { state, nonce } = login(service);
    const to = await service.handleLaunch(await sign(claims(nonce)), state);
    expect(supabase.magicLinkTokenHash).not.toHaveBeenCalled();
    expect(await service.redeem(ticketOf(to))).toEqual({
      path: `/learn/assignments/${ASSIGNMENT}`,
      mode: 'learner',
      tokenHash: 'hash-1',
    });
    expect(supabase.magicLinkTokenHash).toHaveBeenCalledWith(
      'minh.tran@hcmus.edu.vn',
    );
    expect(supabase.createUser).not.toHaveBeenCalled();
  });

  it('không Supabase, không AUTH_DEV_BYPASS thì không đổi được vé', async () => {
    const { service } = makeService({ env: { AUTH_DEV_BYPASS: undefined } });
    const { state, nonce } = login(service);
    const to = await service.handleLaunch(await sign(claims(nonce)), state);
    await expectRejected(service.redeem(ticketOf(to)), 'AUTH_NOT_CONFIGURED');
  });

  it('email @fit.hcmus.edu.vn chưa có tài khoản: tạo người dùng Supabase đánh dấu lti-moodle, khớp nguyên văn chữ thường', async () => {
    const created = {
      id: '0b000000-0000-4000-8000-0000000000f1',
      deletedAt: null,
    };
    const { service, supabase, findAccount } = makeService({
      supabase: true,
      accounts: [null, created],
    });
    const { state, nonce } = login(service);
    const to = await service.handleLaunch(
      await sign(
        claims(nonce, {
          email: 'Lan.Pham@FIT.hcmus.edu.vn',
          name: 'Phạm Lan',
        }),
      ),
      state,
    );
    expect(findAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: 'lan.pham@fit.hcmus.edu.vn' },
      }),
    );
    expect(supabase.createUser).toHaveBeenCalledWith({
      email: 'lan.pham@fit.hcmus.edu.vn',
      name: 'Phạm Lan',
      emailConfirmed: true,
      metadata: { created_via: 'lti-moodle', lti_issuer: ISSUER },
    });
    await service.redeem(ticketOf(to));
    expect(supabase.magicLinkTokenHash).toHaveBeenCalledWith(
      'lan.pham@fit.hcmus.edu.vn',
    );
  });

  it('email @student.hcmus.edu.vn được nhận', async () => {
    const { service, supabase } = makeService({
      supabase: true,
      accounts: [null, { id: MINH, deletedAt: null }],
    });
    const { state, nonce } = login(service);
    await service.handleLaunch(
      await sign(claims(nonce, { email: '23127001@student.hcmus.edu.vn' })),
      state,
    );
    expect(supabase.createUser).toHaveBeenCalledTimes(1);
  });

  it.each([
    'someone@gmail.com',
    'x@evilhcmus.edu.vn',
    'x@hcmus.edu.vn.evil.com',
  ])(
    'email %s ngoài tên miền HCMUS bị từ chối, không tạo tài khoản',
    async (email) => {
      const { service, supabase, findAccount } = makeService({
        supabase: true,
      });
      const { state, nonce } = login(service);
      await expectRejected(
        service.handleLaunch(await sign(claims(nonce, { email })), state),
        'NOT_FOUND',
      );
      expect(findAccount).not.toHaveBeenCalled();
      expect(supabase.createUser).not.toHaveBeenCalled();
    },
  );

  it('emailInDomains: tên miền và mọi tên miền con, không nhận tên miền giống chữ', () => {
    const d = ['hcmus.edu.vn'];
    expect(emailInDomains('a@hcmus.edu.vn', d)).toBe(true);
    expect(emailInDomains('a@fit.hcmus.edu.vn', d)).toBe(true);
    expect(emailInDomains('a@student.hcmus.edu.vn', d)).toBe(true);
    expect(emailInDomains('a@HCMUS.EDU.VN', d)).toBe(true);
    expect(emailInDomains('a@xhcmus.edu.vn', d)).toBe(false);
    expect(emailInDomains('a@hcmus.edu.vn.com', d)).toBe(false);
    expect(emailInDomains('hcmus.edu.vn', d)).toBe(false);
  });

  it('tài khoản đã xoá thì từ chối, không tạo lại', async () => {
    const { service, supabase } = makeService({
      supabase: true,
      account: { id: MINH, deletedAt: NOW },
    });
    const { state, nonce } = login(service);
    await expectRejected(
      service.handleLaunch(await sign(claims(nonce)), state),
      'NOT_FOUND',
    );
    expect(supabase.createUser).not.toHaveBeenCalled();
  });

  it('nhận tham số aquora_assignment như hướng dẫn cho Moodle của khoa', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    const to = await service.handleLaunch(
      await sign(
        claims(nonce, {
          [`${LTI_CLAIM}custom`]: { aquora_assignment: ASSIGNMENT },
        }),
      ),
      state,
    );
    expect((await service.redeem(ticketOf(to))).path).toBe(
      `/learn/assignments/${ASSIGNMENT}`,
    );
  });

  it('aquora_assignment không phải UUID thì VALIDATION_FAILED', async () => {
    const { service } = makeService();
    const { state, nonce } = login(service);
    await expectRejected(
      service.handleLaunch(
        await sign(
          claims(nonce, {
            [`${LTI_CLAIM}custom`]: { aquora_assignment: '<id>' },
          }),
        ),
        state,
      ),
      'VALIDATION_FAILED',
    );
  });

  it('LTI_PLATFORMS rỗng: JWKS vẫn chạy (Moodle cần nó để đăng ký), launch từ Moodle lạ bị từ chối', () => {
    const { service } = makeService({
      env: {
        LTI_PLATFORMS: '[]',
        LTI_PLATFORM_ISSUER: undefined,
        LTI_CLIENT_ID: undefined,
        LTI_DEPLOYMENT_ID: undefined,
        LTI_PLATFORM_AUTH_URL: undefined,
        LTI_PLATFORM_TOKEN_URL: undefined,
        LTI_PLATFORM_JWKS_URL: undefined,
      },
    });
    expect(service.jwks().keys).toHaveLength(1);
    expect(() =>
      service.buildAuthRedirect({
        iss: ISSUER,
        login_hint: '2',
        target_link_uri: TOOL_URL,
      }),
    ).toThrow('Moodle này chưa được đăng ký với Aquora.');
  });

  describe('LTI_PLATFORMS: Moodle Docker và Moodle của khoa cùng lúc', () => {
    const env = {
      LTI_PLATFORMS: JSON.stringify([
        {
          issuer: ISSUER,
          clientId: CLIENT_ID,
          deploymentId: DEPLOYMENT_ID,
          authUrl: `${ISSUER}/mod/lti/auth.php`,
          tokenUrl: `${ISSUER}/mod/lti/token.php`,
          jwksUrl: `${ISSUER}/mod/lti/certs.php`,
        },
        { ...PLATFORM2, deploymentId: 7 },
      ]),
      LTI_PLATFORM_ISSUER: undefined,
    };
    const lineitem2 = `${PLATFORM2.issuer}/mod/lti/services.php/9/lineitems/3/lineitem?type_id=7`;

    function login2(service: LtiService) {
      const url = new URL(
        service.buildAuthRedirect({
          iss: PLATFORM2.issuer,
          client_id: PLATFORM2.clientId,
          lti_deployment_id: '7',
          login_hint: '42',
          target_link_uri: TOOL_URL,
        }),
      );
      return {
        url,
        state: url.searchParams.get('state')!,
        nonce: url.searchParams.get('nonce')!,
      };
    }

    function claims2(nonce: string): Claims {
      return claims(nonce, {
        sub: '42',
        email: 'lan.pham@fit.hcmus.edu.vn',
        [`${LTI_CLAIM}deployment_id`]: '7',
        [LTI_AGS_CLAIM]: {
          scope: ['https://purl.imsglobal.org/spec/lti-ags/scope/score'],
          lineitem: lineitem2,
        },
      });
    }

    it('login chuyển tới auth.php của đúng Moodle, client_id của Moodle đó', () => {
      const { service } = makeService({ env });
      const { url } = login2(service);
      expect(`${url.origin}${url.pathname}`).toBe(PLATFORM2.authUrl);
      expect(url.searchParams.get('client_id')).toBe(PLATFORM2.clientId);
      expect(login(service).url.origin).toBe(ISSUER);
    });

    it('Moodle lạ hay client_id lạ bị từ chối', () => {
      const { service } = makeService({ env });
      expect(() =>
        service.buildAuthRedirect({
          iss: 'https://moodle.khac.edu.vn',
          login_hint: '1',
          target_link_uri: TOOL_URL,
        }),
      ).toThrow(AppError);
      expect(() =>
        service.buildAuthRedirect({
          iss: PLATFORM2.issuer,
          client_id: 'khac',
          login_hint: '1',
          target_link_uri: TOOL_URL,
        }),
      ).toThrow(AppError);
    });

    it('id_token kiểm bằng JWKS của Moodle đã ghi ở state; ký bằng khoá Moodle khác thì từ chối', async () => {
      const { service, keysFor } = makeService({ env });
      const a = login2(service);
      const launch = await service.verifyLaunch(
        await sign(claims2(a.nonce), {
          iss: PLATFORM2.issuer,
          aud: PLATFORM2.clientId,
          key: platform2Key,
          kid: 'fit-1',
        }),
        a.state,
      );
      expect(launch.platform.issuer).toBe(PLATFORM2.issuer);
      expect(keysFor).toHaveBeenLastCalledWith(PLATFORM2.jwksUrl);

      // Token của Moodle Docker gửi vào state của Moodle khoa: sai iss, aud và khoá.
      const b = login2(service);
      await expectRejected(
        service.verifyLaunch(await sign(claims(b.nonce)), b.state),
      );
    });

    it('đóng bài: xin token và gửi điểm ở Moodle đã mở hoạt động, lưu liên kết vào bucket', async () => {
      const fetchFn = jest
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: 'tok2' }), {
            status: 200,
          }),
        )
        .mockResolvedValueOnce(new Response('', { status: 200 }));
      const { service, bucket } = makeService({
        env: { ...env, LTI_STATE_BUCKET: 'lti-prototype' },
        supabase: true,
        fetchFn,
        assignment: {
          questions: [
            {
              type: 'SINGLE_CHOICE',
              text: 'Câu 1',
              options: ['A', 'B'],
              correctIndex: 0,
              timeLimitSec: 20,
            },
          ],
          attempts: [
            {
              accountId: MINH,
              answers: [{ questionIndex: 0, choice: 0, response: null }],
            },
          ],
        },
      });
      const a = login2(service);
      await service.handleLaunch(
        await sign(claims2(a.nonce), {
          iss: PLATFORM2.issuer,
          aud: PLATFORM2.clientId,
          key: platform2Key,
          kid: 'fit-1',
        }),
        a.state,
      );
      const [object, body] = bucket.upload.mock.calls[0];
      expect(object).toBe('line-items.json');
      expect(JSON.parse(body.toString())).toEqual({
        [ASSIGNMENT]: {
          issuer: PLATFORM2.issuer,
          clientId: PLATFORM2.clientId,
          lineitem: lineitem2,
          users: { [MINH]: '42' },
        },
      });

      expect(await service.pushScores(ASSIGNMENT)).toEqual([
        { accountId: MINH, grade10: 10, status: 200 },
      ]);
      expect(fetchFn.mock.calls[0][0]).toBe(PLATFORM2.tokenUrl);
      expect(fetchFn.mock.calls[1][0]).toBe(
        `${PLATFORM2.issuer}/mod/lti/services.php/9/lineitems/3/lineitem/scores?type_id=7`,
      );
    });

    it('API khởi động lại (Render ngủ, deploy lại): đọc liên kết từ bucket rồi vẫn gửi điểm', async () => {
      const fetchFn = jest
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: 'tok2' }), {
            status: 200,
          }),
        )
        .mockResolvedValueOnce(new Response('', { status: 200 }));
      const { service } = makeService({
        env: { ...env, LTI_STATE_BUCKET: 'lti-prototype' },
        supabase: true,
        fetchFn,
        stored: JSON.stringify({
          [ASSIGNMENT]: {
            issuer: PLATFORM2.issuer,
            clientId: PLATFORM2.clientId,
            lineitem: lineitem2,
            users: { [MINH]: '42' },
          },
        }),
        assignment: {
          questions: [
            {
              type: 'SINGLE_CHOICE',
              text: 'Câu 1',
              options: ['A', 'B'],
              correctIndex: 0,
              timeLimitSec: 20,
            },
          ],
          attempts: [
            {
              accountId: MINH,
              answers: [{ questionIndex: 0, choice: 1, response: null }],
            },
          ],
        },
      });
      expect(await service.pushScores(ASSIGNMENT)).toEqual([
        { accountId: MINH, grade10: 0, status: 200 },
      ]);
      expect(JSON.parse(fetchFn.mock.calls[1][1].body)).toMatchObject({
        userId: '42',
        scoreGiven: 0,
      });
    });
  });
});

describe('LtiService: người học tạo từ Moodle vào tổ chức LTI_ORG_ID', () => {
  const ORG = '0a000000-0000-4000-8000-000000000001';
  const NEW_ID = '0b000000-0000-4000-8000-0000000000f1';
  const lan = { email: 'lan.pham@fit.hcmus.edu.vn', name: 'Phạm Lan' };

  async function launchAs(service: LtiService, overrides: Claims = {}) {
    const { state, nonce } = login(service);
    return service.handleLaunch(
      await sign(claims(nonce, { ...lan, ...overrides })),
      state,
    );
  }

  it('vừa tạo tài khoản: thêm vào tổ chức với vai trò Người học, JOINED, chọn làm tổ chức đang dùng', async () => {
    const { service, prisma } = makeService({
      supabase: true,
      env: { LTI_ORG_ID: ORG },
      accounts: [null, { id: NEW_ID, deletedAt: null }],
    });
    await launchAs(service);
    expect(prisma.db.orgMember.upsert).toHaveBeenCalledWith({
      where: { orgId_email: { orgId: ORG, email: lan.email } },
      update: {},
      create: expect.objectContaining({
        orgId: ORG,
        accountId: NEW_ID,
        email: lan.email,
        name: 'Phạm Lan',
        role: 'LEARNER',
        status: 'JOINED',
      }),
    });
    expect(prisma.db.account.updateMany).toHaveBeenCalledWith({
      where: { id: NEW_ID, activeOrgId: null },
      data: { activeOrgId: ORG },
    });
  });

  it('tài khoản có sẵn trên staging (không do Moodle tạo): không đổi tổ chức, vai trò', async () => {
    const { service, prisma, supabase } = makeService({
      supabase: true,
      env: { LTI_ORG_ID: ORG },
      account: { id: MINH, deletedAt: null },
    });
    await launchAs(service);
    expect(supabase.createdVia).toHaveBeenCalledWith(MINH);
    expect(prisma.db.orgMember.upsert).not.toHaveBeenCalled();
  });

  it('tài khoản Moodle tạo lần trước mà chưa vào tổ chức: thêm ở lần mở sau', async () => {
    const { service, prisma } = makeService({
      supabase: true,
      env: { LTI_ORG_ID: ORG },
      account: { id: NEW_ID, deletedAt: null },
      createdVia: 'lti-moodle',
    });
    await launchAs(service);
    expect(prisma.db.orgMember.upsert).toHaveBeenCalledTimes(1);
  });

  it('đã là thành viên tổ chức: không ghi gì', async () => {
    const { service, prisma, supabase } = makeService({
      supabase: true,
      env: { LTI_ORG_ID: ORG },
      account: { id: NEW_ID, deletedAt: null },
      member: { id: 'm1' },
    });
    await launchAs(service);
    expect(supabase.createdVia).not.toHaveBeenCalled();
    expect(prisma.db.orgMember.upsert).not.toHaveBeenCalled();
  });

  it('giảng viên tạo từ Moodle: không tự thêm vào tổ chức (không tự nâng quyền)', async () => {
    const { service, prisma } = makeService({
      supabase: true,
      env: { LTI_ORG_ID: ORG },
      accounts: [null, { id: NEW_ID, deletedAt: null }],
    });
    await launchAs(service, { [`${LTI_CLAIM}roles`]: [ROLE_INSTRUCTOR] });
    expect(prisma.db.orgMember.upsert).not.toHaveBeenCalled();
  });
});
