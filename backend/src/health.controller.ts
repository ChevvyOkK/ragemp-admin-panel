import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { sql, type Kysely } from 'kysely';
import type { GameCommandPublisher } from './core/rabbitmq.js';
import { TOKENS } from './core/tokens.js';
import type { Database } from './db/schema.js';

@ApiTags('health')
@Controller('api/health')
export class HealthController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: Kysely<Database>,
    @Inject(TOKENS.PUBLISHER) private readonly publisher: GameCommandPublisher,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Liveness plus MariaDB and RabbitMQ connectivity (no auth).' })
  async check() {
    let dbOk = false;
    try {
      await sql`SELECT 1`.execute(this.db);
      dbOk = true;
    } catch {
      dbOk = false;
    }

    return {
      status: dbOk ? 'ok' : 'degraded',
      db: dbOk,
      rabbitmq: this.publisher.isConnected(),
    };
  }
}
