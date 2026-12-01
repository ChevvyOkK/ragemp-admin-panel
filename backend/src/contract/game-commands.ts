import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const QUEUES = {
  toGame: 'game.inbox',
} as const;

export const DEAD_LETTER_EXCHANGE = 'dead-letters';
export const DEAD_LETTER_QUEUE = 'dead-letters';

const positiveId = z.number().int().positive();
const loginSchema = z.string().min(1).max(64);
const reasonSchema = z.string().min(1).max(200);

const envelope = <Type extends string, Payload extends z.ZodType>(type: Type, payload: Payload) =>
  z.object({
    id: z.string().uuid(),
    type: z.literal(type),
    at: z.string().datetime(),
    payload,
  });

export const adminGameCommandSchema = z.discriminatedUnion('type', [
  envelope(
    'admin.kick',
    z.object({
      accountId: positiveId,
      adminLogin: loginSchema,
      reason: reasonSchema,
    }),
  ),
  envelope(
    'admin.ban',
    z.object({
      accountId: positiveId,
      adminLogin: loginSchema,
      reason: reasonSchema,
      expiresAt: z.string().datetime().nullable(),
    }),
  ),
  envelope(
    'admin.jail',
    z.object({
      accountId: positiveId,
      characterId: positiveId,
      adminLogin: loginSchema,
      minutes: z.number().int().min(1).max(1440),
      reason: reasonSchema,
    }),
  ),
  envelope(
    'admin.unjail',
    z.object({
      accountId: positiveId,
      characterId: positiveId,
      adminLogin: loginSchema,
    }),
  ),
]);

export type AdminGameCommand = z.infer<typeof adminGameCommandSchema>;
export type AdminGameCommandType = AdminGameCommand['type'];
export type AdminGamePayload<T extends AdminGameCommandType> = Extract<
  AdminGameCommand,
  { type: T }
>['payload'];

export function buildGameCommand<T extends AdminGameCommandType>(
  type: T,
  payload: AdminGamePayload<T>,
  id: string = randomUUID(),
  at: Date = new Date(),
): Extract<AdminGameCommand, { type: T }> {
  return adminGameCommandSchema.parse({
    id,
    type,
    at: at.toISOString(),
    payload,
  }) as Extract<AdminGameCommand, { type: T }>;
}
