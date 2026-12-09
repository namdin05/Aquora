import {
  All,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../../common/auth/public.decorator';
import { AppError } from '../../common/errors/app-error';
import { LtiService } from './lti.service';

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

/**
 * Bản thử LTI 1.3 (SCRUM-349, nhánh spike). Moodle gọi bằng trình duyệt (form POST, chuyển hướng), nên login và launch
 * trả chuyển hướng hoặc trang lỗi HTML tiếng Việt thay vì JSON. Chưa có hợp đồng ở @aquora/contracts vì chưa có ADR.
 */
@ApiExcludeController()
@Public()
@Controller('lti')
export class LtiController {
  constructor(private readonly lti: LtiService) {}

  @Get('jwks')
  jwks() {
    return this.lti.jwks();
  }

  /** Moodle gửi OIDC initiation bằng GET hoặc POST form. */
  @All('login')
  login(@Req() req: Request, @Res() res: Response) {
    try {
      const params = { ...req.query, ...(req.body ?? {}) } as Record<
        string,
        unknown
      >;
      res.redirect(302, this.lti.buildAuthRedirect(params));
    } catch (e) {
      this.renderError(res, e);
    }
  }

  @Post('launch')
  async launch(
    @Body() body: { id_token?: string; state?: string; error?: string },
    @Res() res: Response,
  ) {
    try {
      if (body?.error)
        throw new AppError(
          'UNAUTHENTICATED',
          `Moodle trả lỗi đăng nhập: ${body.error}.`,
        );
      res.redirect(
        302,
        await this.lti.handleLaunch(body?.id_token ?? '', body?.state ?? ''),
      );
    } catch (e) {
      this.renderError(res, e);
    }
  }

  @Post('tickets/redeem')
  @HttpCode(200)
  redeem(@Body() body: { ticket?: string }) {
    return this.lti.redeem(body?.ticket ?? '');
  }

  private renderError(res: Response, e: unknown) {
    const status = e instanceof AppError ? e.status : 500;
    const message =
      e instanceof AppError && e.detail
        ? e.detail
        : 'Không mở được Aquora từ Moodle. Thử lại sau.';
    res
      .status(status)
      .type('html')
      .send(
        `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Aquora</title>` +
          `<body style="font-family:system-ui;max-width:40rem;margin:4rem auto;padding:0 1rem">` +
          `<h1 style="font-size:1.25rem">Không mở được bài trên Aquora</h1><p>${escapeHtml(message)}</p></body></html>`,
      );
  }
}
