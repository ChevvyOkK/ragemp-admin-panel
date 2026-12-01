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
