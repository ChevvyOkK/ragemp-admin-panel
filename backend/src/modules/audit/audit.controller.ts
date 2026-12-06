import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { TOKENS } from '../../core/tokens.js';
import { AdminAuthGuard, MinAdminLevel } from '../auth/auth.guard.js';
import type { AuditStore } from './audit.types.js';

@ApiTags('audit')
@ApiSecurity('cookie')
@ApiSecurity('bearer')
@ApiResponse({ status: 401, description: 'Missing or invalid session' })
@ApiResponse({ status: 403, description: 'Requires admin level 1' })
@Controller('api')
@UseGuards(AdminAuthGuard)
@MinAdminLevel(1)
export class AuditController {
  constructor(@Inject(TOKENS.AUDIT_REPO) private readonly store: AuditStore) {}

  @Get('audit')
  @ApiOperation({ summary: 'Admin action log, newest first.' })
  @ApiQuery({ name: 'action', required: false })
  @ApiQuery({ name: 'adminAccountId', required: false, type: Number })
  @ApiQuery({ name: 'targetAccountId', required: false, type: Number })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: '1..100, default 30' })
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

  @Get('audit/security')
  @ApiOperation({
    summary:
      'Denied actions and failed logins, newest first (level 3). Passwords are never recorded.',
  })
  @ApiResponse({ status: 403, description: 'Requires admin level 3' })
  @ApiQuery({
    name: 'kind',
    required: false,
    description: 'login_failed, login_denied, action_denied',
  })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: '1..100, default 30' })
  @MinAdminLevel(3)
  async listSecurityEvents(
    @Query('kind') kind?: string,
    @Query('page') pageRaw = '1',
    @Query('limit') limitRaw = '30',
  ) {
    const page = Math.max(1, Number.parseInt(pageRaw, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(limitRaw, 10) || 30));
    const result = await this.store.listSecurityEvents({
      kind: kind?.trim() || undefined,
      limit,
      offset: (page - 1) * limit,
    });
    return { ...result, page, limit };
  }

  @Get('alerts')
  @ApiOperation({ summary: 'Anti-cheat alerts written by the game server, newest first.' })
  @ApiQuery({ name: 'type', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: '1..100, default 30' })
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
