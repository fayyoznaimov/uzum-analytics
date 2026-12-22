import { describe, expect, it } from 'vitest';
import { resolvePeriod, shiftMonth, tashkentHour, tashkentKey } from '../period';

describe('period selection', () => {
  it('swaps reversed dates and calculates inclusive days', () => {
    const p = resolvePeriod({ from: '2026-07-13', to: '2026-07-01', compare: true });
    expect(p.fromDate).toBe('2026-07-01');
    expect(p.toDate).toBe('2026-07-13');
    expect(p.days).toBe(13);
    expect(p.prevFromDate).toBe('2026-06-18');
    expect(p.prevToDate).toBe('2026-06-30');
  });
  it('uses Asia/Tashkent day and hour', () => {
    const date = new Date('2026-07-12T20:30:00Z');
    expect(tashkentKey(date)).toBe('2026-07-13');
    expect(tashkentHour(date)).toBe(1);
  });
});

describe('shiftMonth', () => {
  it('сдвигает месяц через границу года в обе стороны', () => {
    expect(shiftMonth('2026-12', 0)).toBe('2026-12');
    expect(shiftMonth('2026-12', -5)).toBe('2026-07');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2027-03', -11)).toBe('2026-04');
  });
});
