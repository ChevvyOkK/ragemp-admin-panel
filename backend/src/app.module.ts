import { Module, type DynamicModule, type OnModuleDestroy } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import type { AppConfig } from './core/config.js';
import { noopPublisher, RabbitGamePublisher, type GameCommandPublisher } from './core/rabbitmq.js';
import { SlidingWindowRateLimiter } from './core/rate-limiter.js';
import { TOKENS } from './core/tokens.js';
import { createDb } from './db/database.js';
import type { Database } from './db/schema.js';
import { HealthController } from './health.controller.js';
import { AuditController } from './modules/audit/audit.controller.js';
import { AuditRepository } from './modules/audit/audit.repository.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AdminAuthGuard } from './modules/auth/auth.guard.js';
import { AuthRepository } from './modules/auth/auth.repository.js';
import { AuthService } from './modules/auth/auth.service.js';
import { EconomyController } from './modules/economy/economy.controller.js';
import { EconomyRepository } from './modules/economy/economy.repository.js';
import { ModerationController } from './modules/moderation/moderation.controller.js';
import { ModerationRepository } from './modules/moderation/moderation.repository.js';
import { ModerationService } from './modules/moderation/moderation.service.js';
import { PlayersController } from './modules/players/players.controller.js';
import { PlayersRepository } from './modules/players/players.repository.js';

export interface AppModuleDeps {
  config: AppConfig;
  db?: Kysely<Database>;
  publisher?: GameCommandPublisher;
  manageLifecycle?: boolean;
}

@Module({})
export class AppModule implements OnModuleDestroy {
  private static managedDb?: Kysely<Database>;
  private static managedPublisher?: GameCommandPublisher;

  static register(deps: AppModuleDeps): DynamicModule {
    const db =
      deps.db ??
      createDb({
        host: deps.config.DB_HOST,
        port: deps.config.DB_PORT,
        database: deps.config.DB_NAME,
        user: deps.config.DB_USER,
        password: deps.config.DB_PASSWORD,
      });

    const publisher =
      deps.publisher ??
      (deps.config.AMQP_URL ? new RabbitGamePublisher(deps.config.AMQP_URL) : noopPublisher);

    if (deps.manageLifecycle !== false) {
      AppModule.managedDb = deps.db ? undefined : db;
      AppModule.managedPublisher = deps.publisher ? undefined : publisher;
    }

    return {
      module: AppModule,
      controllers: [
        HealthController,
        AuthController,
        PlayersController,
        ModerationController,
        EconomyController,
        AuditController,
      ],
      providers: [
        { provide: TOKENS.CONFIG, useValue: deps.config },
        { provide: TOKENS.DB, useValue: db },
        { provide: TOKENS.PUBLISHER, useValue: publisher },
        {
          provide: TOKENS.RATE_LIMITER,
          useValue: new SlidingWindowRateLimiter(10, 15 * 60 * 1000),
        },
        { provide: TOKENS.AUTH_REPO, useValue: new AuthRepository(db) },
        { provide: TOKENS.PLAYERS_REPO, useValue: new PlayersRepository(db) },
        { provide: TOKENS.MODERATION_REPO, useValue: new ModerationRepository(db) },
        { provide: TOKENS.ECONOMY_REPO, useValue: new EconomyRepository(db) },
        { provide: TOKENS.AUDIT_REPO, useValue: new AuditRepository(db) },
        AuthService,
        AdminAuthGuard,
        ModerationService,
      ],
    };
  }

  async onModuleDestroy() {
    await AppModule.managedPublisher?.close().catch(() => undefined);
    await AppModule.managedDb?.destroy().catch(() => undefined);
  }
}

export async function verifyDbConnection(db: Kysely<Database>): Promise<void> {
  await sql`SELECT 1`.execute(db);
}
