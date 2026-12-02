import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { applyGive, MAX_BALANCE } from '../../src/modules/moderation/balance.js';

describe('applyGive', () => {
  it('adds to the chosen balance only', () => {
    expect(applyGive({ cash: 10, bank: 20 }, 'bank', 5)).toEqual({ cash: 10, bank: 25 });
    expect(applyGive({ cash: 10, bank: 20 }, 'cash', 5)).toEqual({ cash: 15, bank: 20 });
  });

  it('allows reaching exactly the INT UNSIGNED ceiling', () => {
    expect(applyGive({ cash: MAX_BALANCE - 1, bank: 0 }, 'cash', 1).cash).toBe(MAX_BALANCE);
  });

  it('rejects an amount that would overflow instead of letting MariaDB fail with a 500', () => {
    expect(() => applyGive({ cash: MAX_BALANCE - 1, bank: 0 }, 'cash', 2)).toThrow(
      BadRequestException,
    );
    expect(() => applyGive({ cash: 0, bank: 4_250_000_000 }, 'bank', 100_000_000)).toThrow(
      /maximum/,
    );
  });
});
