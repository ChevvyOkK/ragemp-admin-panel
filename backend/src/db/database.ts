import { Kysely, MysqlDialect, sql, type Migration, type MigrationProvider } from 'kysely';
import { createPool } from 'mysql2';
import type { Database } from './schema.js';

const TABLE_OPTIONS = sql`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const schemaMigration: Migration = {
  async up(db: Kysely<unknown>) {
    await db.schema
      .createTable('accounts')
      .ifNotExists()
      .addColumn('id', 'integer', (col) => col.unsigned().autoIncrement().primaryKey())
      .addColumn('login', 'varchar(20)', (col) => col.notNull().unique())
      .addColumn('password_hash', 'char(60)', (col) => col.notNull())
      .addColumn('created_at', 'datetime', (col) => col.notNull().defaultTo(sql`CURRENT_TIMESTAMP`))
      .addColumn('last_login_at', 'datetime')
      .addColumn('admin_level', sql`tinyint`, (col) => col.unsigned().notNull().defaultTo(0))
      .addColumn('discord_tag', 'varchar(64)')
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    await db.schema
      .createTable('characters')
      .ifNotExists()
      .addColumn('id', 'integer', (col) => col.unsigned().autoIncrement().primaryKey())
      .addColumn('account_id', 'integer', (col) => col.unsigned().notNull().unique())
      .addColumn('first_name', 'varchar(16)', (col) => col.notNull())
      .addColumn('last_name', 'varchar(16)', (col) => col.notNull())
      .addColumn('gender', sql`enum('male', 'female')`, (col) => col.notNull())
      .addColumn('father', sql`tinyint`, (col) => col.unsigned().notNull())
      .addColumn('mother', sql`tinyint`, (col) => col.unsigned().notNull())
      .addColumn('similarity', sql`tinyint`, (col) => col.unsigned().notNull())
      .addColumn('skin_tone', sql`tinyint`, (col) => col.unsigned().notNull())
      .addColumn('hair', sql`tinyint`, (col) => col.unsigned().notNull())
      .addColumn('hair_color', sql`tinyint`, (col) => col.unsigned().notNull())
      .addColumn('eye_color', sql`tinyint`, (col) => col.unsigned().notNull())
      .addColumn('pos_x', 'double precision', (col) => col.notNull())
      .addColumn('pos_y', 'double precision', (col) => col.notNull())
      .addColumn('pos_z', 'double precision', (col) => col.notNull())
      .addColumn('heading', 'double precision', (col) => col.notNull())
      .addColumn('health', sql`tinyint`, (col) => col.unsigned().notNull())
      .addColumn('cash', 'integer', (col) => col.unsigned().notNull())
      .addColumn('bank', 'integer', (col) => col.unsigned().notNull())
      .addColumn('created_at', 'datetime', (col) => col.notNull().defaultTo(sql`CURRENT_TIMESTAMP`))
      .addUniqueConstraint('characters_name_unique', ['first_name', 'last_name'])
      .addForeignKeyConstraint('characters_account_fk', ['account_id'], 'accounts', ['id'], (fk) =>
        fk.onDelete('cascade'),
      )
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    await db.schema
      .createTable('inventory_items')
      .ifNotExists()
      .addColumn('character_id', 'integer', (col) => col.unsigned().notNull())
      .addColumn('slot', sql`tinyint`, (col) => col.unsigned().notNull())
      .addColumn('item_key', 'varchar(32)', (col) => col.notNull())
      .addColumn('quantity', 'smallint', (col) => col.unsigned().notNull())
      .addPrimaryKeyConstraint('inventory_items_pk', ['character_id', 'slot'])
      .addCheckConstraint('inventory_items_quantity_positive', sql`quantity > 0`)
      .addForeignKeyConstraint(
        'inventory_items_character_fk',
        ['character_id'],
        'characters',
        ['id'],
        (fk) => fk.onDelete('cascade'),
      )
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    await db.schema
      .createTable('bans')
      .ifNotExists()
      .addColumn('id', 'integer', (col) => col.unsigned().autoIncrement().primaryKey())
      .addColumn('account_id', 'integer', (col) => col.unsigned().notNull())
      .addColumn('admin_account_id', 'integer', (col) => col.unsigned())
      .addColumn('reason', 'varchar(200)', (col) => col.notNull())
      .addColumn('created_at', 'datetime', (col) => col.notNull().defaultTo(sql`CURRENT_TIMESTAMP`))
      .addColumn('expires_at', 'datetime')
      .addForeignKeyConstraint('bans_account_fk', ['account_id'], 'accounts', ['id'], (fk) =>
        fk.onDelete('cascade'),
      )
      .addForeignKeyConstraint('bans_admin_fk', ['admin_account_id'], 'accounts', ['id'], (fk) =>
        fk.onDelete('set null'),
      )
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    await db.schema
      .createTable('admin_audit')
      .ifNotExists()
      .addColumn('id', 'integer', (col) => col.unsigned().autoIncrement().primaryKey())
      .addColumn('admin_account_id', 'integer', (col) => col.unsigned().notNull())
      .addColumn('action', 'varchar(32)', (col) => col.notNull())
      .addColumn('target_account_id', 'integer', (col) => col.unsigned())
      .addColumn('details', 'json', (col) => col.notNull())
      .addColumn('created_at', 'datetime', (col) => col.notNull().defaultTo(sql`CURRENT_TIMESTAMP`))
      .addForeignKeyConstraint(
        'admin_audit_admin_fk',
        ['admin_account_id'],
        'accounts',
        ['id'],
        (fk) => fk.onDelete('restrict'),
      )
      .addForeignKeyConstraint(
        'admin_audit_target_fk',
        ['target_account_id'],
        'accounts',
        ['id'],
        (fk) => fk.onDelete('set null'),
      )
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    await db.schema
      .createTable('money_transactions')
      .ifNotExists()
      .addColumn('id', 'integer', (col) => col.unsigned().autoIncrement().primaryKey())
      .addColumn('character_id', 'integer', (col) => col.unsigned().notNull())
      .addColumn('kind', sql`enum('cash', 'bank')`, (col) => col.notNull())
      .addColumn('amount', 'integer', (col) => col.notNull())
      .addColumn('balance_after', 'integer', (col) => col.unsigned().notNull())
      .addColumn('reason', 'varchar(32)', (col) => col.notNull())
      .addColumn('counterparty_character_id', 'integer', (col) => col.unsigned())
      .addColumn('created_at', 'datetime', (col) => col.notNull().defaultTo(sql`CURRENT_TIMESTAMP`))
      .addForeignKeyConstraint(
        'money_transactions_character_fk',
        ['character_id'],
        'characters',
        ['id'],
        (fk) => fk.onDelete('restrict'),
      )
      .addForeignKeyConstraint(
        'money_transactions_counterparty_fk',
        ['counterparty_character_id'],
        'characters',
        ['id'],
        (fk) => fk.onDelete('set null'),
      )
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    await db.schema
      .createTable('anticheat_alerts')
      .ifNotExists()
      .addColumn('id', 'integer', (col) => col.unsigned().autoIncrement().primaryKey())
      .addColumn('character_id', 'integer', (col) => col.unsigned())
      .addColumn('player_name', 'varchar(64)', (col) => col.notNull())
      .addColumn('type', 'varchar(32)', (col) => col.notNull())
      .addColumn('details', 'json', (col) => col.notNull())
      .addColumn('created_at', 'datetime', (col) => col.notNull().defaultTo(sql`CURRENT_TIMESTAMP`))
      .addForeignKeyConstraint(
        'anticheat_alerts_character_fk',
        ['character_id'],
        'characters',
        ['id'],
        (fk) => fk.onDelete('set null'),
      )
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    await db.schema
      .createTable('jail_sentences')
      .ifNotExists()
      .addColumn('id', 'integer', (col) => col.unsigned().autoIncrement().primaryKey())
      .addColumn('character_id', 'integer', (col) => col.unsigned().notNull())
      .addColumn('admin_account_id', 'integer', (col) => col.unsigned())
      .addColumn('reason', 'varchar(200)', (col) => col.notNull())
      .addColumn('minutes', 'smallint', (col) => col.unsigned().notNull())
      .addColumn('remaining_seconds', 'integer', (col) => col.unsigned().notNull())
      .addColumn('created_at', 'datetime', (col) => col.notNull().defaultTo(sql`CURRENT_TIMESTAMP`))
      .addColumn('released_at', 'datetime')
      .addForeignKeyConstraint(
        'jail_sentences_character_fk',
        ['character_id'],
        'characters',
        ['id'],
        (fk) => fk.onDelete('restrict'),
      )
      .addForeignKeyConstraint(
        'jail_sentences_admin_fk',
        ['admin_account_id'],
        'accounts',
        ['id'],
        (fk) => fk.onDelete('set null'),
      )
      .modifyEnd(TABLE_OPTIONS)
      .execute();
  },

  async down(db: Kysely<unknown>) {
    for (const table of [
      'jail_sentences',
      'anticheat_alerts',
      'money_transactions',
      'admin_audit',
      'bans',
      'inventory_items',
      'characters',
      'accounts',
    ]) {
      await db.schema.dropTable(table).ifExists().execute();
    }
  },
};

const outboxMigration: Migration = {
  async up(db: Kysely<unknown>) {
    await db.schema
      .createTable('admin_outbox')
      .ifNotExists()
      .addColumn('id', 'bigint', (col) => col.unsigned().autoIncrement().primaryKey())
      .addColumn('message_id', 'char(36)', (col) => col.notNull().unique())
      .addColumn('type', 'varchar(32)', (col) => col.notNull())
      .addColumn('body', 'json', (col) => col.notNull())
      .addColumn('attempts', 'integer', (col) => col.unsigned().notNull().defaultTo(0))
      .addColumn('next_attempt_at', sql`datetime(6)`, (col) =>
        col.notNull().defaultTo(sql`CURRENT_TIMESTAMP(6)`),
      )
      .addColumn('last_error', 'varchar(255)')
      .addColumn('created_at', sql`datetime(6)`, (col) =>
        col.notNull().defaultTo(sql`CURRENT_TIMESTAMP(6)`),
      )
      .addColumn('published_at', sql`datetime(6)`)
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    // The relay scans "unpublished and due" rows in id order.
    await db.schema
      .createIndex('admin_outbox_pending_idx')
      .on('admin_outbox')
      .columns(['published_at', 'next_attempt_at', 'id'])
      .execute();
  },

  async down(db: Kysely<unknown>) {
    await db.schema.dropTable('admin_outbox').ifExists().execute();
  },
};

const revokedTokensMigration: Migration = {
  async up(db: Kysely<unknown>) {
    await db.schema
      .createTable('revoked_tokens')
      .ifNotExists()
      .addColumn('jti', 'char(36)', (col) => col.primaryKey())
      .addColumn('account_id', 'integer', (col) => col.unsigned().notNull())
      .addColumn('expires_at', 'datetime', (col) => col.notNull())
      .addColumn('created_at', 'datetime', (col) => col.notNull().defaultTo(sql`CURRENT_TIMESTAMP`))
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    // Rows only matter until the token would have expired anyway; this index serves the purge.
    await db.schema
      .createIndex('revoked_tokens_expires_idx')
      .on('revoked_tokens')
      .column('expires_at')
      .execute();
  },

  async down(db: Kysely<unknown>) {
    await db.schema.dropTable('revoked_tokens').ifExists().execute();
  },
};

const securityEventsMigration: Migration = {
  async up(db: Kysely<unknown>) {
    // No foreign keys on purpose: a failed login has no account, and history must outlive account deletion.
    await db.schema
      .createTable('admin_security_events')
      .ifNotExists()
      .addColumn('id', 'bigint', (col) => col.unsigned().autoIncrement().primaryKey())
      .addColumn('kind', 'varchar(32)', (col) => col.notNull())
      .addColumn('admin_account_id', 'integer', (col) => col.unsigned())
      .addColumn('login', 'varchar(64)')
      .addColumn('ip', 'varchar(45)')
      .addColumn('action', 'varchar(64)')
      .addColumn('target_account_id', 'integer', (col) => col.unsigned())
      .addColumn('details', 'json', (col) => col.notNull())
      .addColumn('created_at', 'datetime', (col) => col.notNull().defaultTo(sql`CURRENT_TIMESTAMP`))
      .modifyEnd(TABLE_OPTIONS)
      .execute();

    await db.schema
      .createIndex('admin_security_events_kind_idx')
      .on('admin_security_events')
      .columns(['kind', 'id'])
      .execute();
  },

  async down(db: Kysely<unknown>) {
    await db.schema.dropTable('admin_security_events').ifExists().execute();
  },
};

const ledgerIndexesMigration: Migration = {
  async up(db: Kysely<unknown>) {
    // Reconciliation sums amount per (character, kind): with amount in the index it never touches the table rows.
    await db.schema
      .createIndex('money_tx_ledger_idx')
      .on('money_transactions')
      .columns(['character_id', 'kind', 'amount'])
      .execute();
    // Window reports filter by created_at and group by reason: also answered from the index alone.
    await db.schema
      .createIndex('money_tx_window_idx')
      .on('money_transactions')
      .columns(['created_at', 'reason', 'amount'])
      .execute();
  },

  async down(db: Kysely<unknown>) {
    await db.schema.dropIndex('money_tx_window_idx').on('money_transactions').execute();
    await db.schema.dropIndex('money_tx_ledger_idx').on('money_transactions').execute();
  },
};

export const migrationProvider: MigrationProvider = {
  async getMigrations() {
    return {
      '2026-12-01-01-ragemp-schema': schemaMigration,
      '2026-12-06-01-admin-outbox': outboxMigration,
      '2026-12-06-02-revoked-tokens': revokedTokensMigration,
      '2026-12-06-03-security-events': securityEventsMigration,
      '2026-12-06-04-ledger-indexes': ledgerIndexesMigration,
    };
  },
};

export function createDb(opts: {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new MysqlDialect({
      pool: createPool({
        host: opts.host,
        port: opts.port,
        database: opts.database,
        user: opts.user,
        password: opts.password,
        connectionLimit: 10,
      }),
    }),
  });
}
