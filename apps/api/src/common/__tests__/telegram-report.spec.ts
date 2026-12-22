import { describe, expect, it } from 'vitest';
import { buildMiniAppSummary } from '../telegram-miniapp';
import { formatPeriodReport, groupOtherFees, reportRange, reportsDue, shortMoney, summarizeWaiting } from '../telegram-report';

const overview = (metrics: Record<string, unknown>, advertising: Record<string, unknown> = {}) => ({
  shop: { name: 'Parisa Home' },
  metrics: {
    orderedUnits: 42, orderedRevenue: 4_600_000, orderedPayout: 3_300_000,
    paidUnits: 35, revenue: 3_900_000, payout: 2_800_000,
    cogs: 1_500_000, commission: 900_000, commissionPercent: 23.1, marketplaceLogistics: 230_000,
    advertisingExpense: 160_000, taxExpense: 39_000,
    returnedTodayUnits: 2, returnedTodayAmount: 180_000, returnedTodayOrders: 2,
    ...metrics,
  },
  advertising: { totalExpense: 160_000, topPromotionExpense: 150_000, orderBoostExpense: 10_000, ...advertising },
});
const summaryOf = (metrics: Record<string, unknown>, advertising?: Record<string, unknown>) =>
  buildMiniAppSummary(overview(metrics, advertising), { key: 'yesterday', from: '2026-11-30', to: '2026-11-30', title: '30.11 (вс)' });

describe('итоги в Telegram: периоды', () => {
  it('вчера — каждый день, неделя — по понедельникам, месяц — 1-го числа', () => {
    expect(reportsDue('2026-12-02')).toEqual(['day']);
    expect(reportsDue('2026-11-30')).toEqual(['day', 'week']); // понедельник
    expect(reportsDue('2026-12-01')).toEqual(['day', 'month']);
    expect(reportsDue('2027-02-01')).toEqual(['day', 'week', 'month']); // понедельник и 1-е
  });

  it('закрытые периоды: вчера, прошлая неделя пн–вс, прошлый месяц', () => {
    expect(reportRange('day', '2026-12-01')).toEqual({ kind: 'day', from: '2026-11-30', to: '2026-11-30', title: '30.11 (пн)' });
    expect(reportRange('week', '2026-11-30')).toEqual({ kind: 'week', from: '2026-11-23', to: '2026-11-29', title: 'неделя 23.11–29.11' });
    expect(reportRange('week', '2026-12-02')).toMatchObject({ from: '2026-11-23', to: '2026-11-29' }); // в среду — та же прошлая неделя
    expect(reportRange('month', '2026-12-01')).toEqual({ kind: 'month', from: '2026-11-01', to: '2026-11-30', title: 'ноябрь 2026' });
    expect(reportRange('month', '2027-01-01')).toMatchObject({ from: '2026-12-01', to: '2026-12-31', title: 'декабрь 2026' });
  });

  it('деньги коротко', () => {
    expect(shortMoney(4_600_000)).toBe('4,6 млн');
    expect(shortMoney(28_512_000)).toBe('28,5 млн');
    expect(shortMoney(180_400)).toBe('180 тыс.');
    expect(shortMoney(950)).toBe('950 сум');
  });

  it('хранение и штрафы — по смыслу, код С000003 бывает кириллицей', () => {
    expect(groupOtherFees([
      { code: 'С000003', label: 'Оплата за услуги хранения', amount: 300_000 },
      { code: 'С000004', label: 'Оплата за услуги хранения собранного возврата по накладной №', amount: 1_500 },
      { code: 'C000007', label: 'Штраф за расхождения (Недостача) при приемке', amount: 30_000 },
      { code: 'X1', label: 'Фотостудия', amount: 50_000 },
    ], 12_000)).toEqual([
      { label: 'хранение', amount: 301_500 },
      { label: 'прочие сборы Uzum', amount: 50_000 },
      { label: 'штрафы приёмки', amount: 30_000 },
      { label: 'прочие удержания Uzum', amount: 12_000 },
    ]);
    // Так приходит с сервера 30.11.2026: код латиницей в верхнем регистре, подписи по-узбекски.
    expect(groupOtherFees([
      { code: 'C000007', label: 'Qabul qilish vaqtida omborda № 110004240868 yuk xati bo‘yicha farqlar (Mahsulot yetishmasligi) uchun jarima', amount: 270_000 },
      { code: 'С000004', label: '1006756961 - sonli yukxat boʻyicha yigʻilgan qaytarishni saqlash xizmatlari uchun toʻlov', amount: 1_500 },
    ])).toEqual([{ label: 'штрафы приёмки', amount: 270_000 }, { label: 'хранение', amount: 1_500 }]);
    // Неделя 23–29.11.2026: «Asosiy xizmat» (код У00019) — основная услуга Uzum, 330 000.
    expect(groupOtherFees([
      { code: 'У00019', label: 'Asosiy xizmat', amount: 330_000 },
      { code: 'С000003', label: "Saqlash xizmatlari uchun to'lov", amount: 96_960 },
    ])).toEqual([{ label: 'основная услуга Uzum', amount: 330_000 }, { label: 'хранение', amount: 96_960 }]);
  });
});

describe('итоги в Telegram: текст', () => {
  const fees = [{ code: 'С000003', label: 'Оплата за услуги хранения', amount: 40_000 }];

  it('день с известной прибылью: заказы, выкуп, расходы по статьям, прибыль и маржа', () => {
    const text = formatPeriodReport({ range: reportRange('day', '2026-12-01'), summary: summaryOf({ profit: 950_000, profitKnown: true }), fees, deductions: 0 });
    expect(text).toBe([
      '📊 Итоги дня 30.11 (пн)',
      'Заказали: 42 шт на 4,6 млн',
      'Выкупили: 35 шт на 3,9 млн, к выплате 2,8 млн',
      'Возвраты: 2 шт',
      '',
      'Расходы: 2,87 млн',
      '• себестоимость 1,5 млн',
      '• комиссия Uzum 900 тыс. (23,1 %)',
      '• логистика Uzum 230 тыс.',
      '• реклама 160 тыс. (4,1 %): Буст в ТОП 150 тыс., Буст заказов 10 тыс.',
      '• хранение 40 тыс.',
      '• налог 39 тыс.',
      '',
      'Прибыль: 950 тыс. · маржа 24,4 %',
    ].join('\n'));
  });

  it('прибыль не закрыта — «на сейчас» и что её уточнит; не известна вовсе — «не рассчитана», а не 0', () => {
    const current = formatPeriodReport({ range: reportRange('day', '2026-12-01'), summary: summaryOf({ profit: 900_000, profitKnown: false }, { freshExpenseMayBeIncomplete: true }), fees: [], deductions: 0 });
    expect(current).toContain('• реклама 160 тыс. (4,1 %): Буст в ТОП 150 тыс., Буст заказов 10 тыс. — за последний день Uzum ещё не всё списал');
    expect(current).toContain('Прибыль на сейчас: 900 тыс. · маржа 23,1 %');
    expect(current).toContain('Уточнится: реклама за свежие дни — Uzum списывает её на следующий день');
    const unknown = formatPeriodReport({ range: reportRange('day', '2026-12-01'), summary: summaryOf({ profit: null, profitKnown: false, realizedMissingCostItems: 3 }), fees: [], deductions: 0 });
    expect(unknown).toContain('Прибыль: не рассчитана — позиций без себестоимости: 3');
    expect(unknown).not.toMatch(/Прибыль: 0/);
  });

  it('день: сколько заказов ждут выкупа сейчас, не только за день отчёта', () => {
    const now = new Date('2026-12-01T09:00:00+05:00');
    const waiting = summarizeWaiting([
      { units: 2, revenue: 200_000, payout: 140_000, payoutReported: true, orderedAt: new Date('2026-11-30T15:00:00+05:00') },
      { units: 1, revenue: 109_900, payout: 77_000, payoutReported: true, orderedAt: new Date('2026-11-20T10:00:00+05:00') },
    ], now);
    expect(waiting).toEqual({ orders: 2, units: 3, revenue: 309_900, payout: 217_000, staleUnits: 1, staleDays: 7 });
    const text = formatPeriodReport({ range: reportRange('day', '2026-12-01'), summary: summaryOf({ profit: 950_000, profitKnown: true }), waiting, fees: [], deductions: 0 });
    expect(text.split('\n').slice(1, 5)).toEqual([
      'Заказали: 42 шт на 4,6 млн',
      'Выкупили: 35 шт на 3,9 млн, к выплате 2,8 млн',
      'Возвраты: 2 шт',
      'Ждут выкупа сейчас: 3 шт на 310 тыс., к выплате 217 тыс. (из них дольше 7 дней — 1 шт)',
    ]);
    // Uzum ещё не сообщил выплату хотя бы по одному заказу — неполную сумму к выплате не печатаем.
    const partial = summarizeWaiting([{ units: 1, revenue: 59_900, payout: 0, payoutReported: false, orderedAt: now }], now);
    expect(partial.payout).toBeNull();
    expect(formatPeriodReport({ range: reportRange('day', '2026-12-01'), summary: summaryOf({}), waiting: partial, fees: [], deductions: 0 })).toContain('Ждут выкупа сейчас: 1 шт на 60 тыс.\n');
    expect(formatPeriodReport({ range: reportRange('day', '2026-12-01'), summary: summaryOf({}), waiting: summarizeWaiting([], now), fees: [], deductions: 0 })).not.toContain('Ждут выкупа');
  });

  it('неделя: сравнение с прошлой и средние в день', () => {
    const summary = buildMiniAppSummary(overview({ profit: 6_000_000, profitKnown: true, orderedUnits: 308, paidUnits: 280 }), { key: 'week', from: '2026-11-23', to: '2026-11-29', title: 'неделя 23.11–29.11' });
    const text = formatPeriodReport({ range: reportRange('week', '2026-11-30'), summary, fees: [], deductions: 0, delta: { units: 12.4, revenue: -3.2, profit: 8 } });
    expect(text.split('\n')[0]).toBe('📅 Итоги недели 23.11–29.11');
    expect(text).toContain('К прошлой неделе: выкуп +12 %, выручка −3 %');
    expect(text).toContain('Прибыль к прошлому периоду: +8 %');
    expect(text).toContain('В среднем в день: заказов 44 шт, выкупов 40 шт');
    const month = formatPeriodReport({ range: reportRange('month', '2026-12-01'), summary, fees: [], deductions: 0, delta: { units: 5, revenue: null, profit: null } });
    expect(month.split('\n')[0]).toBe('🗓 Итоги месяца: ноябрь 2026');
    expect(month).toContain('К прошлому месяцу: выкуп +5 %');
  });

  it('месяц: свои расходы — отдельной строкой после прибыли по товарам', () => {
    const range = reportRange('month', '2026-12-01');
    const at = { key: 'month' as const, from: '2026-11-01', to: '2026-11-30', title: 'ноябрь 2026' };
    const report = (metrics: Record<string, unknown>, ownExpenses: number | null, advertising?: Record<string, unknown>) =>
      formatPeriodReport({ range, summary: buildMiniAppSummary(overview(metrics, advertising), at), fees: [], deductions: 0, ownExpenses });
    const closed = report({ profit: 6_000_000, profitKnown: true }, 4_500_000);
    expect(closed).toContain('Прибыль: 6 млн');
    expect(closed).toContain('Свои расходы: 4,5 млн · после них 1,5 млн');
    // Расходов больше прибыли — минус показываем как есть.
    expect(report({ profit: 6_000_000, profitKnown: true }, 7_000_000)).toContain('Свои расходы: 7 млн · после них −1 млн');
    // Прибыль ещё уточнится рекламой — остаток тоже «на сейчас».
    expect(report({ profit: 6_000_000, profitKnown: false }, 4_500_000, { freshExpenseMayBeIncomplete: true })).toContain('Свои расходы: 4,5 млн · после них на сейчас 1,5 млн');
    // Прибыль не рассчитана — остаток не выдумываем.
    const unknown = report({ profit: null, profitKnown: false, realizedMissingCostItems: 3 }, 4_500_000);
    expect(unknown).toContain('Свои расходы: 4,5 млн\n');
    expect(unknown).not.toContain('после них');
    // Расходы не внесены — строки нет.
    expect(report({ profit: 6_000_000, profitKnown: true }, 0)).not.toContain('Свои расходы');
    expect(report({ profit: 6_000_000, profitKnown: true }, null)).not.toContain('Свои расходы');
  });
});
