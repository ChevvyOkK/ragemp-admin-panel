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
