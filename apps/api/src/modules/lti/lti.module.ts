import { Module } from '@nestjs/common';
import { createRemoteJWKSet, type JWTVerifyGetKey } from 'jose';
import { LtiController } from './lti.controller';
import {
  LTI_FETCH,
  LTI_PLATFORM_KEYS,
  LtiService,
  type PlatformKeysFn,
} from './lti.service';

/** Một bộ JWKS từ xa (có cache của jose) cho mỗi Public keyset URL. */
function platformKeys(): PlatformKeysFn {
  const sets = new Map<string, JWTVerifyGetKey>();
  return (url) => {
    let set = sets.get(url);
    if (!set) {
      set = createRemoteJWKSet(new URL(url));
      sets.set(url, set);
    }
    return set;
  };
}

/** Bản thử LTI 1.3 với Moodle (SCRUM-349). Chỉ trên nhánh spike; bản thật cần ADR-0011 và bộ 9 tệp (báo cáo mục 4.1). */
@Module({
  controllers: [LtiController],
  providers: [
    LtiService,
    { provide: LTI_PLATFORM_KEYS, useFactory: platformKeys },
    {
      provide: LTI_FETCH,
      useValue: (url: string, init?: RequestInit) => fetch(url, init),
    },
  ],
})
export class LtiModule {}
