import { describe, expect, it } from 'vitest';
import { BUSINESS_EXPENSE_CATEGORIES, BUSINESS_EXPENSE_KEYS, BusinessExpenseLike, businessExpenseLabel, isCalendarDay, normalizeBusinessExpense, ownExpenseMonths, profitAfterOwnExpenses, summarizeBusinessExpenses } from '../business-expenses';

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

describe('ownExpenseMonths', () => {
  const month = (key: string, to: string, extra: Partial<{ revenue: number; units: number; orders: number; profit: number; inputsKnown: boolean; final: boolean }> = {}) => ({
    month: key, from: `${key}-01`, to, days: Number(to.slice(8)), revenue: 60_000_000, units: 900, orders: 800, profit: 15_000_000, inputsKnown: true, final: true, ...extra,
  });

  it('к каждому месяцу — свои расходы этого месяца и остаток', () => {
    const rows = ownExpenseMonths(
      [month('2026-11', '2026-11-30'), month('2026-12', '2026-12-22', { profit: 9_000_000, final: false })],
      [entry('a', '2026-12-01', 'SALARY', 3_500_000), entry('b', '2026-12-10', 'RENT', 1_500_000), entry('c', '2026-11-01', 'SALARY', 3_500_000), entry('d', '2026-11-30', 'CONTENT', 800_000)],
      '2026-12',
    );
    expect(rows.map((row) => row.month)).toEqual(['2026-12', '2026-11']);
    expect(rows[0]).toMatchObject({ current: true, profit: 9_000_000, profitFinal: false, ownExpenses: 5_000_000, ownCount: 2, afterOwn: 4_000_000 });
    expect(rows[0].ownByCategory).toEqual([{ key: 'SALARY', label: 'Зарплата', amount: 3_500_000 }, { key: 'RENT', label: 'Аренда', amount: 1_500_000 }]);
    expect(rows[1]).toMatchObject({ current: false, profit: 15_000_000, profitFinal: true, ownExpenses: 4_300_000, afterOwn: 10_700_000 });
  });

  it('расход идущего месяца, записанный будущим днём, пока не считается', () => {
    const [row] = ownExpenseMonths([month('2026-12', '2026-12-22')], [entry('a', '2026-12-25', 'SALARY', 3_500_000), entry('b', '2026-12-22', 'RENT', 1_500_000)], '2026-12');
    expect(row.ownExpenses).toBe(1_500_000);
    expect(row.afterOwn).toBe(13_500_000);
  });

  it('без рассчитанной прибыли остаток не считает, расходы всё равно показывает', () => {
    const [row] = ownExpenseMonths([month('2026-12', '2026-12-22', { inputsKnown: false, final: false })], [entry('a', '2026-12-01', 'SALARY', 3_500_000)], '2026-12');
    expect(row.profit).toBeNull();
    expect(row.profitFinal).toBe(false);
    expect(row.ownExpenses).toBe(3_500_000);
    expect(row.afterOwn).toBeNull();
  });

  it('месяц без внесённых расходов — остаток пустой, а не равный прибыли', () => {
    const [row] = ownExpenseMonths([month('2026-12', '2026-12-22')], [], '2026-12');
    expect(row.ownExpenses).toBe(0);
    expect(row.afterOwn).toBeNull();
  });

  it('отбрасывает старые пустые месяцы, но не пустой месяц посреди истории и не идущий', () => {
    const empty = { revenue: 0, units: 0, orders: 0, profit: 0 };
    const rows = ownExpenseMonths(
      [month('2026-07', '2026-07-31', empty), month('2026-08', '2026-08-31', empty), month('2026-09', '2026-09-30'), month('2026-10', '2026-10-31', empty), month('2026-11', '2026-11-30')],
      [], '2026-11',
    );
    expect(rows.map((row) => row.month)).toEqual(['2026-11', '2026-10', '2026-09']);
    expect(ownExpenseMonths([month('2026-12', '2026-12-01', empty)], [], '2026-12')).toHaveLength(1);
    // Расход или сбор Uzum без единого выкупа — месяц остаётся.
    expect(ownExpenseMonths([month('2026-07', '2026-07-31', empty), month('2026-08', '2026-08-31')], [entry('a', '2026-07-15', 'RENT', 1_000_000)], '2026-08')).toHaveLength(2);
    expect(ownExpenseMonths([month('2026-07', '2026-07-31', { ...empty, profit: -40_000 }), month('2026-08', '2026-08-31')], [], '2026-08')).toHaveLength(2);
  });
});
