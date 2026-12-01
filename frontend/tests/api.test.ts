import { describe, expect, it } from 'vitest';
import { formatDateTime, formatMoney } from '../src/api';

describe('frontend formatters', () => {
  it('formats money amounts with dollar prefix and grouping', () => {
    expect(formatMoney(0)).toBe('$0');
    expect(formatMoney(125000)).toBe('$125,000');
  });

  it('handles null dates gracefully', () => {
    expect(formatDateTime(null)).toBe('—');
  });
});
