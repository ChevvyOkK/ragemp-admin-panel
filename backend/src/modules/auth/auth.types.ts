export interface AdminPrincipal {
  accountId: number;
  login: string;
  adminLevel: number;
}

export interface AuthAccountRow {
  id: number;
  login: string;
  password_hash: string;
  admin_level: number;
}

export interface AuthStore {
  findByLogin(login: string): Promise<AuthAccountRow | undefined>;
  findById(id: number): Promise<Pick<AuthAccountRow, 'id' | 'login' | 'admin_level'> | undefined>;
}

/** Server-side list of token ids (jti) that were logged out before their natural expiry. */
export interface TokenDenylist {
  revoke(jti: string, accountId: number, expiresAt: Date): Promise<void>;
  isRevoked(jti: string): Promise<boolean>;
}
