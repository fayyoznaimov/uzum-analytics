import { describe, expect, it } from 'vitest';
import { BUSINESS_EXPENSE_CATEGORIES, BUSINESS_EXPENSE_KEYS, BusinessExpenseLike, businessExpenseLabel, isCalendarDay, normalizeBusinessExpense, profitAfterOwnExpenses, summarizeBusinessExpenses } from '../business-expenses';

const entry = (id: string, day: string, category: string, amount: number, extra: Partial<BusinessExpenseLike> = {}): BusinessExpenseLike => ({ id, day, category, amount, note: null, ...extra });

describe('категории своих расходов', () => {
  it('ключи уникальны, у каждой есть название', () => {
    expect(new Set(BUSINESS_EXPENSE_KEYS).size).toBe(BUSINESS_EXPENSE_CATEGORIES.length);
    for (const category of BUSINESS_EXPENSE_CATEGORIES) expect(category.label.trim()).not.toBe('');
  });

  it('нет категорий для того, что уже вычтено из прибыли: закупка товара и налог с оборота', () => {
    const labels = BUSINESS_EXPENSE_CATEGORIES.map((category) => category.label.toLowerCase()).join(' | ');
    expect(labels).not.toMatch(/налог|закуп|себестоим/);
  });

  it('неизвестный ключ читается как «Прочее»', () => {
    expect(businessExpenseLabel('SALARY')).toBe('Зарплата');
    expect(businessExpenseLabel('REMOVED_KEY')).toBe('Прочее');
  });
});

describe('isCalendarDay', () => {
  it('принимает настоящие даты и отклоняет несуществующие', () => {
    expect(isCalendarDay('2026-12-22')).toBe(true);
    expect(isCalendarDay('2028-02-29')).toBe(true);
    expect(isCalendarDay('2026-02-31')).toBe(false);
    expect(isCalendarDay('22.12.2026')).toBe(false);
    expect(isCalendarDay('')).toBe(false);
  });
});

describe('normalizeBusinessExpense', () => {
  it('приводит запись к виду для базы: сумма до тийинов, пустая заметка — null', () => {
    expect(normalizeBusinessExpense({ day: '2026-12-01', category: 'SALARY', amount: '3500000.005', note: '  ' }))
      .toEqual({ day: '2026-12-01', category: 'SALARY', amount: 3500000.01, note: null });
    expect(normalizeBusinessExpense({ day: '2026-12-05', category: 'CONTENT', amount: 800000, note: ' съёмка халатов ' }).note).toBe('съёмка халатов');
  });

  it('объясняет, что не так', () => {
    const base = { day: '2026-12-01', category: 'RENT', amount: 1_000_000 };
    expect(() => normalizeBusinessExpense({ ...base, day: '2026-13-01' })).toThrow('Укажите дату расхода');
    expect(() => normalizeBusinessExpense({ ...base, category: 'TAXES' })).toThrow('Выберите категорию расхода');
    expect(() => normalizeBusinessExpense({ ...base, amount: 0 })).toThrow('Сумма должна быть больше нуля');
    expect(() => normalizeBusinessExpense({ ...base, amount: -5 })).toThrow('Сумма должна быть больше нуля');
    expect(() => normalizeBusinessExpense({ ...base, amount: 'abc' })).toThrow('Сумма должна быть больше нуля');
    expect(() => normalizeBusinessExpense({ ...base, amount: 100_000_000_000 })).toThrow('проверьте нули');
    expect(() => normalizeBusinessExpense({ ...base, note: 'я'.repeat(301) })).toThrow('Заметка длиннее 300 знаков');
  });
});

describe('summarizeBusinessExpenses', () => {
  const entries = [
    entry('a', '2026-12-01', 'SALARY', 3_000_000, { createdAt: '2026-12-01T05:00:00Z' }),
    entry('b', '2026-12-01', 'RENT', 1_500_000, { createdAt: '2026-12-01T06:00:00Z' }),
    entry('c', '2026-12-15', 'SALARY', 1_000_000),
    entry('d', '2026-11-30', 'SERVICES', 190_000),
    entry('e', '2026-12-22', 'REMOVED_KEY', 500_000),
  ];

  it('берёт только дни периода, границы включительно', () => {
    const summary = summarizeBusinessExpenses(entries, '2026-12-01', '2026-12-15');
    expect(summary.count).toBe(3);
    expect(summary.total).toBe(5_500_000);
    expect(summary.rows.map((row) => row.id)).toEqual(['c', 'b', 'a']);
  });

  it('разбивка по категориям сходится с итогом, крупные статьи первыми', () => {
    const summary = summarizeBusinessExpenses(entries, '2026-12-01', '2026-12-31');
    expect(summary.byCategory.map((row) => [row.key, row.amount, row.count])).toEqual([['SALARY', 4_000_000, 2], ['RENT', 1_500_000, 1], ['OTHER', 500_000, 1]]);
    expect(summary.byCategory.reduce((sum, row) => sum + row.amount, 0)).toBe(summary.total);
    expect(summary.byCategory.reduce((sum, row) => sum + row.sharePercent, 0)).toBeCloseTo(100, 6);
    expect(summary.rows.find((row) => row.id === 'e')?.label).toBe('Прочее');
  });

  it('пустой период — нули без деления на ноль', () => {
    expect(summarizeBusinessExpenses(entries, '2027-01-01', '2027-01-31')).toEqual({ total: 0, count: 0, byCategory: [], rows: [] });
  });
});

describe('profitAfterOwnExpenses', () => {
  it('вычитает свои расходы из рассчитанной прибыли, может уйти в минус', () => {
    expect(profitAfterOwnExpenses(12_000_000, true, 4_500_000)).toBe(7_500_000);
    expect(profitAfterOwnExpenses(1_000_000, true, 4_500_000)).toBe(-3_500_000);
    expect(profitAfterOwnExpenses(0, true, 0)).toBe(0);
  });

  it('не считает, пока прибыль по товарам не рассчитана', () => {
    expect(profitAfterOwnExpenses(12_000_000, false, 4_500_000)).toBeNull();
    expect(profitAfterOwnExpenses(null, true, 4_500_000)).toBeNull();
    expect(profitAfterOwnExpenses(Number.NaN, true, 0)).toBeNull();
  });
});
