import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AdminAuthGuard, CurrentAdmin, MinAdminLevel } from '../auth/auth.guard.js';
import type { AdminPrincipal } from '../auth/auth.types.js';
import { ModerationService } from './moderation.service.js';

const kickSchema = z.object({ reason: z.string().trim().min(1).max(200) });
const banSchema = z.object({
  hours: z
    .number()
    .int()
    .min(0)
    .max(24 * 365 * 5),
  reason: z.string().trim().min(1).max(200),
});
const jailSchema = z.object({
  minutes: z.number().int().min(1).max(1440),
  reason: z.string().trim().min(1).max(200),
});
const giveMoneySchema = z.object({
  kind: z.enum(['cash', 'bank']),
  amount: z.number().int().min(1).max(100_000_000),
});

@Controller('api/players/:accountId')
@UseGuards(AdminAuthGuard)
export class ModerationController {
  constructor(@Inject(ModerationService) private readonly moderation: ModerationService) {}

  @Post('kick')
  @MinAdminLevel(1)
  kick(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param('accountId', ParseIntPipe) accountId: number,
    @Body() body: unknown,
  ) {
    const parsed = kickSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid kick payload');
    return this.moderation.kick(admin, accountId, parsed.data.reason);
  }

  @Post('ban')
  @MinAdminLevel(2)
  ban(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param('accountId', ParseIntPipe) accountId: number,
    @Body() body: unknown,
  ) {
    const parsed = banSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid ban payload');
    return this.moderation.ban(admin, accountId, parsed.data.hours, parsed.data.reason);
  }

  @Post('jail')
  @MinAdminLevel(1)
  jail(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param('accountId', ParseIntPipe) accountId: number,
    @Body() body: unknown,
  ) {
    const parsed = jailSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid jail payload');
    return this.moderation.jail(admin, accountId, parsed.data.minutes, parsed.data.reason);
  }

  @Post('unjail')
  @MinAdminLevel(1)
  unjail(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param('accountId', ParseIntPipe) accountId: number,
  ) {
    return this.moderation.unjail(admin, accountId);
  }

  @Post('givemoney')
  @MinAdminLevel(3)
  giveMoney(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param('accountId', ParseIntPipe) accountId: number,
    @Body() body: unknown,
  ) {
    const parsed = giveMoneySchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid givemoney payload');
    return this.moderation.giveMoney(admin, accountId, parsed.data.kind, parsed.data.amount);
  }
}
