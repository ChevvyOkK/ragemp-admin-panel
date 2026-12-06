import type { SecurityEvent, SecurityLog } from '../../src/modules/audit/security-log.js';
import type { TokenDenylist } from '../../src/modules/auth/auth.types.js';

export class MemoryDenylist implements TokenDenylist {
  readonly revoked = new Map<string, { accountId: number; expiresAt: Date }>();

  async revoke(jti: string, accountId: number, expiresAt: Date): Promise<void> {
    this.revoked.set(jti, { accountId, expiresAt });
  }

  async isRevoked(jti: string): Promise<boolean> {
    return this.revoked.has(jti);
  }
}

export class MemorySecurityLog implements SecurityLog {
  readonly events: SecurityEvent[] = [];

  async record(event: SecurityEvent): Promise<void> {
    this.events.push(event);
  }
}
