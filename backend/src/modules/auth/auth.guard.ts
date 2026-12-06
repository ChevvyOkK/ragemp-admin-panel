import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { SecurityLog } from '../audit/security-log.js';
import { TOKENS } from '../../core/tokens.js';
import { AuthService } from './auth.service.js';
import type { AdminPrincipal } from './auth.types.js';

export const ADMIN_COOKIE_NAME = 'ragemp_admin_token';
export const MIN_ADMIN_LEVEL_KEY = 'min_admin_level';

export const MinAdminLevel = (level: number) => SetMetadata(MIN_ADMIN_LEVEL_KEY, level);

export type AuthedRequest = Request & { admin?: AdminPrincipal };

export const CurrentAdmin = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AdminPrincipal => {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.admin) throw new UnauthorizedException('Not authenticated');
    return req.admin;
  },
);

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(TOKENS.SECURITY_LOG) private readonly securityLog: SecurityLog,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const token = extractToken(req);
    if (!token) throw new UnauthorizedException('Missing authentication token');

    const admin = await this.authService.verifyToken(token);
    req.admin = admin;

    const requiredLevel =
      this.reflector.getAllAndOverride<number>(MIN_ADMIN_LEVEL_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 1;

    if (admin.adminLevel < requiredLevel) {
      await this.securityLog.record({
        kind: 'action_denied',
        adminAccountId: admin.accountId,
        ip: req.ip,
        // The route pattern, not the raw URL: bounded values and no ids or query strings in the log.
        action: `${req.method} ${String(req.route?.path ?? 'unknown')}`,
        targetAccountId: parseTargetId(req.params?.accountId),
        details: { reason: 'level_too_low', required: requiredLevel, actual: admin.adminLevel },
      });
      throw new ForbiddenException(`Requires admin level ${requiredLevel}`);
    }

    return true;
  }
}

export function extractToken(req: Request): string | undefined {
  const cookieToken = (req.cookies as Record<string, string> | undefined)?.[ADMIN_COOKIE_NAME];
  if (cookieToken) return cookieToken;

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  return undefined;
}

function parseTargetId(raw: unknown): number | undefined {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}
