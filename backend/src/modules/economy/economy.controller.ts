import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import type { AppConfig } from '../../core/config.js';
import { ApiOperation, ApiQuery, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { TOKENS } from '../../core/tokens.js';
import { AdminAuthGuard, MinAdminLevel } from '../auth/auth.guard.js';
import type { EconomyStore } from './economy.types.js';

@ApiTags('economy')
@ApiSecurity('cookie')
@ApiSecurity('bearer')
@ApiResponse({ status: 401, description: 'Missing or invalid session' })
@ApiResponse({ status: 403, description: 'Requires admin level 1' })
@Controller('api/economy')
@UseGuards(AdminAuthGuard)
@MinAdminLevel(1)
export class EconomyController {
  constructor(
    @Inject(TOKENS.ECONOMY_REPO) private readonly store: EconomyStore,
    @Inject(TOKENS.CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('overview')
  @ApiOperation({
    summary: 'Money supply, flows by reason, top earners, ledger mismatches and income spikes.',
  })
  @ApiQuery({
    name: 'hours',
    required: false,
    enum: [24, 168, 720],
    description: 'Window; other values fall back to 24',
  })
  overview(@Query('hours') hoursRaw = '24') {
    const parsed = Number.parseInt(hoursRaw, 10);
    const windowHours = [24, 168, 720].includes(parsed) ? parsed : 24;
    return this.store.getOverview(windowHours, this.config.ANOMALY_INCOME_THRESHOLD);
  }
}
