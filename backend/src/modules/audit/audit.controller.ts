import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { TOKENS } from '../../core/tokens.js';
import { AdminAuthGuard, MinAdminLevel } from '../auth/auth.guard.js';
import type { AuditStore } from './audit.types.js';

@Controller('api')
@UseGuards(AdminAuthGuard)
@MinAdminLevel(1)
export class AuditController {
  constructor(@Inject(TOKENS.AUDIT_REPO) private readonly store: AuditStore) {}

  @Get('audit')
  async listAudit(
    @Query('action') action?: string,
    @Query('adminAccountId') adminRaw?: string,
    @Query('targetAccountId') targetRaw?: string,
    @Query('page') pageRaw = '1',
    @Query('limit') limitRaw = '30',
  ) {
    const page = Math.max(1, Number.parseInt(pageRaw, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(limitRaw, 10) || 30));
    const adminAccountId = adminRaw ? Number.parseInt(adminRaw, 10) || undefined : undefined;
    const targetAccountId = targetRaw ? Number.parseInt(targetRaw, 10) || undefined : undefined;
    const result = await this.store.listAudit({
      action: action?.trim() || undefined,
      adminAccountId,
      targetAccountId,
      limit,
      offset: (page - 1) * limit,
    });
    return { ...result, page, limit };
  }

  @Get('alerts')
  async listAlerts(
    @Query('type') type?: string,
    @Query('page') pageRaw = '1',
    @Query('limit') limitRaw = '30',
  ) {
    const page = Math.max(1, Number.parseInt(pageRaw, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(limitRaw, 10) || 30));
    const result = await this.store.listAlerts({
      type: type?.trim() || undefined,
      limit,
      offset: (page - 1) * limit,
    });
    return { ...result, page, limit };
  }
}
