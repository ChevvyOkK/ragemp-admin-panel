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
import { TOKENS } from '../../core/tokens.js';
import { AdminAuthGuard, MinAdminLevel } from '../auth/auth.guard.js';
import type { PlayersStore } from './players.types.js';

const MAX_QUERY_LENGTH = 64;

@Controller('api/players')
@UseGuards(AdminAuthGuard)
@MinAdminLevel(1)
export class PlayersController {
  constructor(@Inject(TOKENS.PLAYERS_REPO) private readonly store: PlayersStore) {}

  @Get()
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
  async getDossier(@Param('accountId', ParseIntPipe) accountId: number) {
    const dossier = await this.store.findDossier(accountId);
    if (!dossier) throw new NotFoundException('Player account not found');
    return dossier;
  }
}
