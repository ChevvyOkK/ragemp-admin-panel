import { BadRequestException } from '@nestjs/common';
import type { MoneyKind } from './moderation.types.js';

// characters.cash / bank are INT UNSIGNED in the shared schema.
export const MAX_BALANCE = 4_294_967_295;

/** Pure balance math for givemoney; rejects what the INT UNSIGNED column cannot hold. */
export function applyGive(
  balance: { cash: number; bank: number },
  kind: MoneyKind,
  amount: number,
): { cash: number; bank: number } {
  const next = balance[kind] + amount;
  if (next > MAX_BALANCE) {
    throw new BadRequestException(`Balance would exceed the maximum of ${MAX_BALANCE}`);
  }
  return { ...balance, [kind]: next };
}
