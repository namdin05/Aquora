import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet } from 'jose';
import type { Env } from '../../config/env.validation';
import { LtiController } from './lti.controller';
import { LTI_FETCH, LTI_PLATFORM_KEYS, LtiService } from './lti.service';

/** Bản thử LTI 1.3 với Moodle (SCRUM-349). Chỉ trên nhánh spike; bản thật cần ADR-0011 và bộ 9 tệp (báo cáo mục 4.1). */
@Module({
  controllers: [LtiController],
  providers: [
    LtiService,
    {
      provide: LTI_PLATFORM_KEYS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const url = config.get('LTI_PLATFORM_JWKS_URL', { infer: true });
        return url ? createRemoteJWKSet(new URL(url)) : null;
      },
    },
    {
      provide: LTI_FETCH,
      useValue: (url: string, init?: RequestInit) => fetch(url, init),
    },
  ],
})
export class LtiModule {}
