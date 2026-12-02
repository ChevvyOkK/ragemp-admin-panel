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
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { jsonSchema } from '../../openapi/zod-schema.js';
import { AdminAuthGuard, CurrentAdmin, MinAdminLevel } from '../auth/auth.guard.js';
import type { AdminPrincipal } from '../auth/auth.types.js';
import { ModerationService } from './moderation.service.js';

export const kickSchema = z.object({ reason: z.string().trim().min(1).max(200) });
export const banSchema = z.object({
  hours: z
    .number()
    .int()
    .min(0)
    .max(24 * 365 * 5),
  reason: z.string().trim().min(1).max(200),
});
export const jailSchema = z.object({
  minutes: z.number().int().min(1).max(1440),
  reason: z.string().trim().min(1).max(200),
});
export const giveMoneySchema = z.object({
  kind: z.enum(['cash', 'bank']),
  amount: z.number().int().min(1).max(100_000_000),
});

@ApiTags('moderation')
@ApiCreatedResponse({
  description: 'Applied; body reports whether the command was queued to the game server',
})
@ApiSecurity('cookie')
@ApiSecurity('bearer')
@ApiParam({ name: 'accountId', type: Number, description: 'accounts.id of the target player' })
@ApiForbiddenResponse({
  description: 'Admin level too low, or target is an admin of equal or higher level',
})
@ApiNotFoundResponse({ description: 'Target account not found' })
@Controller('api/players/:accountId')
@UseGuards(AdminAuthGuard)
export class ModerationController {
  constructor(@Inject(ModerationService) private readonly moderation: ModerationService) {}

  @Post('kick')
  @ApiOperation({
    summary: 'Kick a player (level 1). Audited and published to game.inbox as admin.kick.',
  })
  @ApiBody({ schema: jsonSchema(kickSchema) })
  @ApiBadRequestResponse({ description: 'Invalid payload' })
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
  @ApiOperation({
    summary:
      'Ban a player; hours = 0 is permanent (level 2). Audited, stored in bans, published as admin.ban.',
  })
  @ApiBody({ schema: jsonSchema(banSchema) })
  @ApiBadRequestResponse({ description: 'Invalid payload' })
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
  @ApiOperation({
    summary: 'Jail a player, replacing any active sentence (level 1). Published as admin.jail.',
  })
  @ApiBody({ schema: jsonSchema(jailSchema) })
  @ApiBadRequestResponse({ description: 'Invalid payload or target has no character' })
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
  @ApiOperation({
    summary: 'Release an active jail sentence (level 1). Published as admin.unjail.',
  })
  @ApiBadRequestResponse({ description: 'No active sentence or target has no character' })
  @MinAdminLevel(1)
  unjail(
    @CurrentAdmin() admin: AdminPrincipal,
    @Param('accountId', ParseIntPipe) accountId: number,
  ) {
    return this.moderation.unjail(admin, accountId);
  }

  @Post('givemoney')
  @ApiOperation({
    summary: 'Add cash or bank money in one transaction with ledger and audit rows (level 3).',
  })
  @ApiBody({ schema: jsonSchema(giveMoneySchema) })
  @ApiBadRequestResponse({
    description: 'Invalid payload, no character, or balance would overflow INT UNSIGNED',
  })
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
