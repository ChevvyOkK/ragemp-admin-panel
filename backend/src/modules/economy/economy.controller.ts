import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import type { AppConfig } from '../../core/config.js';
import { TOKENS } from '../../core/tokens.js';
import { AdminAuthGuard, MinAdminLevel } from '../auth/auth.guard.js';
import type { EconomyStore } from './economy.types.js';

@Controller('api/economy')
@UseGuards(AdminAuthGuard)
@MinAdminLevel(1)
export class EconomyController {
  constructor(
    @Inject(TOKENS.ECONOMY_REPO) private readonly store: EconomyStore,
    @Inject(TOKENS.CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('overview')
  overview(@Query('hours') hoursRaw = '24') {
    const parsed = Number.parseInt(hoursRaw, 10);
    const windowHours = [24, 168, 720].includes(parsed) ? parsed : 24;
    return this.store.getOverview(windowHours, this.config.ANOMALY_INCOME_THRESHOLD);
  }
}
