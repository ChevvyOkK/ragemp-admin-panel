export interface AuditRecord {
  id: number;
  adminAccountId: number;
  adminLogin: string;
  action: string;
  targetAccountId: number | null;
  targetLogin: string | null;
  details: Record<string, unknown>;
  createdAt: Date;
}

export interface AnticheatAlertRecord {
  id: number;
  characterId: number | null;
  playerName: string;
  type: string;
  details: Record<string, unknown>;
  createdAt: Date;
}

export interface AuditStore {
  listSecurityEvents(filter: {
    kind?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: SecurityEventRecord[]; total: number }>;

  listAudit(filter: {
    action?: string;
    adminAccountId?: number;
    targetAccountId?: number;
    limit: number;
    offset: number;
  }): Promise<{ items: AuditRecord[]; total: number }>;

  listAlerts(filter: {
    type?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: AnticheatAlertRecord[]; total: number }>;
}

export interface SecurityEventRecord {
  id: number;
  kind: string;
  adminAccountId: number | null;
  login: string | null;
  ip: string | null;
  action: string | null;
  targetAccountId: number | null;
  details: Record<string, unknown>;
  createdAt: Date;
}
