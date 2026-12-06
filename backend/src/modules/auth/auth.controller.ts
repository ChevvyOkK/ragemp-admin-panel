import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiBody, ApiOperation, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { jsonSchema } from '../../openapi/zod-schema.js';
import type { AppConfig } from '../../core/config.js';
import { TOKENS } from '../../core/tokens.js';
import { ADMIN_COOKIE_NAME, AdminAuthGuard, CurrentAdmin, extractToken } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import type { AdminPrincipal } from './auth.types.js';

export const loginBodySchema = z.object({
  login: z.string().trim().min(1).max(20),
  password: z.string().min(1).max(128),
});

@ApiTags('auth')
@Controller('api/auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(TOKENS.CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('login')
  @ApiOperation({ summary: 'Log in with the in-game account; sets the httpOnly session cookie.' })
  @ApiBody({ schema: jsonSchema(loginBodySchema) })
  @ApiResponse({ status: 200, description: 'Logged in; body contains the admin principal' })
  @ApiResponse({ status: 400, description: 'Invalid payload' })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  @ApiResponse({ status: 403, description: 'Account is not an admin (admin_level = 0)' })
  @ApiResponse({ status: 429, description: 'Too many attempts for this IP or IP+login' })
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = loginBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException('Invalid login payload');
    }

    const clientKey = req.ip || 'unknown';
    const { token, admin } = await this.authService.login(
      parsed.data.login,
      parsed.data.password,
      clientKey,
    );

    res.cookie(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.NODE_ENV === 'production',
      maxAge: this.config.JWT_TTL_SECONDS * 1000,
      path: '/',
    });

    return { admin };
  }

  @Post('logout')
  @ApiOperation({
    summary: 'End the session: the token id is denylisted server-side and the cookie is cleared.',
  })
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = extractToken(req);
    if (token) await this.authService.logout(token);
    res.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
    return { ok: true };
  }

  @Get('me')
  @ApiOperation({ summary: 'Current admin, with admin_level re-read from the database.' })
  @ApiSecurity('cookie')
  @ApiSecurity('bearer')
  @ApiResponse({ status: 401, description: 'Missing or invalid session' })
  @UseGuards(AdminAuthGuard)
  me(@CurrentAdmin() admin: AdminPrincipal) {
    return { admin };
  }
}
