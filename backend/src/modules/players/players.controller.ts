import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { TOKENS } from '../../core/tokens.js';
import { AdminAuthGuard, MinAdminLevel } from '../auth/auth.guard.js';
import type { PlayersStore } from './players.types.js';

const MAX_QUERY_LENGTH = 64;

@ApiTags('players')
@ApiSecurity('cookie')
@ApiSecurity('bearer')
@ApiResponse({ status: 401, description: 'Missing or invalid session' })
@ApiResponse({ status: 403, description: 'Requires admin level 1' })
@Controller('api/players')
@UseGuards(AdminAuthGuard)
@MinAdminLevel(1)
export class PlayersController {
  constructor(@Inject(TOKENS.PLAYERS_REPO) private readonly store: PlayersStore) {}

  @Get()
  @ApiOperation({
    summary: 'Search by login, character name, Discord tag or numeric account or character id.',
  })
  @ApiQuery({ name: 'q', required: false, description: 'At most 64 characters' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: '1..50, default 20' })
  @ApiResponse({ status: 400, description: 'Query longer than 64 characters' })
  async list(@Query('q') q = '', @Query('page') pageRaw = '1', @Query('limit') limitRaw = '20') {
    if (q.length > MAX_QUERY_LENGTH) {
      throw new BadRequestException(`Query must be at most ${MAX_QUERY_LENGTH} characters`);
    }
    const page = Math.max(1, Number.parseInt(pageRaw, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(limitRaw, 10) || 20));
    const offset = (page - 1) * limit;
    const result = await this.store.search(q, limit, offset);
    return { ...result, page, limit };
  }

  @Get(':accountId')
  @ApiOperation({
    summary: 'Player dossier: character, inventory, last 50 transactions, bans, jails, alerts.',
  })
  @ApiParam({ name: 'accountId', type: Number })
  @ApiResponse({ status: 404, description: 'Player account not found' })
  async getDossier(@Param('accountId', ParseIntPipe) accountId: number) {
    const dossier = await this.store.findDossier(accountId);
    if (!dossier) throw new NotFoundException('Player account not found');
    return dossier;
  }
}
