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
