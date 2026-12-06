import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { AppConfig } from '../../core/config.js';
import type { SlidingWindowRateLimiter } from '../../core/rate-limiter.js';
import { TOKENS } from '../../core/tokens.js';
import type { SecurityLog } from '../audit/security-log.js';
import type { AdminPrincipal, AuthStore, TokenDenylist } from './auth.types.js';

interface TokenClaims {
  sub: string;
  jti?: string;
  exp?: number;
  login: string;
  adminLevel: number;
}

export const MAX_ATTEMPTS_PER_IP = 30;

// Constant-time fallback hash so unknown logins take roughly the same CPU time as wrong passwords.
const DUMMY_BCRYPT_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8u1S5J8d3x9e5Y5d5P8e5R8h5C5t1K';

@Injectable()
export class AuthService {
  constructor(
    @Inject(TOKENS.AUTH_REPO) private readonly store: AuthStore,
    @Inject(TOKENS.CONFIG) private readonly config: AppConfig,
    @Inject(TOKENS.RATE_LIMITER) private readonly limiter: SlidingWindowRateLimiter,
    @Inject(TOKENS.DENYLIST) private readonly denylist: TokenDenylist,
    @Inject(TOKENS.SECURITY_LOG) private readonly securityLog: SecurityLog,
  ) {}

  async login(
    login: string,
    password: string,
    clientKey: string,
  ): Promise<{ token: string; admin: AdminPrincipal }> {
    // Two buckets: per ip+login stops brute force on one account, per ip stops password spraying
    // across many logins from one address.
    const withinIpLimit = this.limiter.tryConsume(`ip:${clientKey}`, MAX_ATTEMPTS_PER_IP);
    const withinLoginLimit = this.limiter.tryConsume(`${clientKey}:${login.toLowerCase()}`);
    if (!withinIpLimit || !withinLoginLimit) {
      throw new HttpException(
        'Too many login attempts, try again later',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const account = await this.store.findByLogin(login);
    const hash = account?.password_hash ?? DUMMY_BCRYPT_HASH;
    const valid = await bcrypt.compare(password, hash);

    // Rate-limited attempts (429 above) are not logged: an attacker could otherwise grow the table at will.
    // Only the typed login and the client address are stored, never the password.
    if (!account || !valid) {
      await this.securityLog.record({
        kind: 'login_failed',
        adminAccountId: account?.id,
        login,
        ip: clientKey,
        details: { reason: account ? 'bad_password' : 'unknown_login' },
      });
      throw new UnauthorizedException('Invalid credentials');
    }
    if (account.admin_level < 1) {
      await this.securityLog.record({
        kind: 'login_denied',
        adminAccountId: account.id,
        login,
        ip: clientKey,
        details: { reason: 'not_an_admin', adminLevel: account.admin_level },
      });
      throw new ForbiddenException('Admin access required');
    }

    this.limiter.reset(`${clientKey}:${login.toLowerCase()}`);

    const admin: AdminPrincipal = {
      accountId: account.id,
      login: account.login,
      adminLevel: account.admin_level,
    };
    const token = jwt.sign(
      { sub: String(admin.accountId), login: admin.login, adminLevel: admin.adminLevel },
      this.config.JWT_SECRET,
      { expiresIn: this.config.JWT_TTL_SECONDS, algorithm: 'HS256', jwtid: randomUUID() },
    );
    return { token, admin };
  }

  /** Revokes the session behind this token so it stops working before its TTL; bad tokens are ignored. */
  async logout(token: string): Promise<void> {
    let claims: TokenClaims;
    try {
      claims = this.decode(token);
    } catch {
      return;
    }
    const accountId = Number(claims.sub);
    if (!claims.jti || !claims.exp || !Number.isInteger(accountId)) return;
    await this.denylist.revoke(claims.jti, accountId, new Date(claims.exp * 1000));
  }

  private decode(token: string): TokenClaims {
    return jwt.verify(token, this.config.JWT_SECRET, { algorithms: ['HS256'] }) as TokenClaims;
  }

  async verifyToken(token: string): Promise<AdminPrincipal> {
    let claims: TokenClaims;
    try {
      claims = this.decode(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired session');
    }
    // Every token this service issues carries a jti; one without it cannot be revoked, so refuse it.
    if (!claims.jti || (await this.denylist.isRevoked(claims.jti))) {
      throw new UnauthorizedException('Session has been revoked');
    }

    const accountId = Number(claims.sub);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      throw new UnauthorizedException('Invalid token subject');
    }

    // Re-read current admin_level from DB so demoted admins lose panel access immediately.
    const account = await this.store.findById(accountId);
    if (!account || account.admin_level < 1) {
      throw new ForbiddenException('Admin privileges revoked');
    }

    return {
      accountId: account.id,
      login: account.login,
      adminLevel: account.admin_level,
    };
  }
}
