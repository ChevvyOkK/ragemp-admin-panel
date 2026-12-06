import type { ColumnType, Generated } from 'kysely';

// Matches ragemp-rp-server schema so the panel operates on the exact same MariaDB tables.
export interface AccountsTable {
  id: Generated<number>;
  login: string;
  password_hash: string;
  created_at: Generated<Date>;
  last_login_at: Date | null;
  admin_level: Generated<number>;
  discord_tag: string | null;
}

export interface CharactersTable {
  id: Generated<number>;
  account_id: number;
  first_name: string;
  last_name: string;
  gender: 'male' | 'female';
  father: number;
  mother: number;
  similarity: number;
  skin_tone: number;
  hair: number;
  hair_color: number;
  eye_color: number;
  pos_x: number;
  pos_y: number;
  pos_z: number;
  heading: number;
  health: number;
  cash: number;
  bank: number;
  created_at: Generated<Date>;
}

export interface InventoryItemsTable {
  character_id: number;
  slot: number;
  item_key: string;
  quantity: number;
}

export interface BansTable {
  id: Generated<number>;
  account_id: number;
  admin_account_id: number | null;
  reason: string;
  created_at: Generated<Date>;
  expires_at: Date | null;
}

export interface AdminAuditTable {
  id: Generated<number>;
  admin_account_id: number;
  action: string;
  target_account_id: number | null;
  details: ColumnType<Record<string, unknown>, string, never>;
  created_at: Generated<Date>;
}

export interface MoneyTransactionsTable {
  id: Generated<number>;
  character_id: number;
  kind: 'cash' | 'bank';
  amount: number;
  balance_after: number;
  reason: string;
  counterparty_character_id: number | null;
  created_at: Generated<Date>;
}

export interface AnticheatAlertsTable {
  id: Generated<number>;
  character_id: number | null;
  player_name: string;
  type: string;
  details: ColumnType<Record<string, unknown>, string, never>;
  created_at: Generated<Date>;
}

export interface JailSentencesTable {
  id: Generated<number>;
  character_id: number;
  admin_account_id: number | null;
  reason: string;
  minutes: number;
  remaining_seconds: number;
  created_at: Generated<Date>;
  released_at: Date | null;
}

export interface AdminOutboxTable {
  id: Generated<number>;
  message_id: string;
  type: string;
  body: ColumnType<unknown, string, never>;
  attempts: Generated<number>;
  next_attempt_at: Generated<Date>;
  last_error: string | null;
  created_at: Generated<Date>;
  published_at: Date | null;
}

export interface RevokedTokensTable {
  jti: string;
  account_id: number;
  expires_at: Date;
  created_at: Generated<Date>;
}

export interface AdminSecurityEventsTable {
  id: Generated<number>;
  kind: string;
  admin_account_id: number | null;
  login: string | null;
  ip: string | null;
  action: string | null;
  target_account_id: number | null;
  details: ColumnType<Record<string, unknown>, string, never>;
  created_at: Generated<Date>;
}

export interface Database {
  accounts: AccountsTable;
  characters: CharactersTable;
  inventory_items: InventoryItemsTable;
  bans: BansTable;
  admin_audit: AdminAuditTable;
  money_transactions: MoneyTransactionsTable;
  anticheat_alerts: AnticheatAlertsTable;
  jail_sentences: JailSentencesTable;
  admin_outbox: AdminOutboxTable;
  revoked_tokens: RevokedTokensTable;
  admin_security_events: AdminSecurityEventsTable;
}
