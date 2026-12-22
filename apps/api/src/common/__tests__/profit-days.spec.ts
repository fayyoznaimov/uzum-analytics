import { describe, expect, it } from 'vitest';
import { buildProfitDays, profitMonths } from '../profit-days';

describe('buildProfitDays', () => {
  it('reconciles daily profit from already attributed advertising', () => {
    const from = new Date('2026-08-09T00:00:00+05:00');
    const to = new Date('2026-08-10T23:59:59+05:00');
    const result = buildProfitDays(from, to, [{
      date: from, revenue: 1_000, units: 2, payout: 700, productCost: 200,
      packagingAndAdditional: 20, marketplaceLogistics: 100, warehouseLogistics: 30, tax: 10,
    }], [{ date: from, revenue: 900, units: 2 }], [{ date: from, amount: 40 }]);

    const day = result.days.find((row) => row.date === '2026-08-09')!;
    expect(day.advertising).toBe(40);
    expect(day.purchasedRevenue).toBe(900);
    expect(day.profit).toBe(400);
    expect(result.summary.marginPercent).toBe(40);
  });

  it('subtracts order-unrelated Uzum fees (storage, warehouse fines) from profit', () => {
    const from = new Date('2026-08-09T00:00:00+05:00');
    const to = new Date('2026-08-09T23:59:59+05:00');
    const result = buildProfitDays(from, to, [{
      date: from, revenue: 1_000, units: 2, payout: 700, productCost: 200,
      packagingAndAdditional: 20, marketplaceLogistics: 100, warehouseLogistics: 30, tax: 10,
    }], [], [{ date: from, amount: 40 }], [], [{ date: from, amount: 25 }]);

    const day = result.days[0];
    expect(day.otherFees).toBe(25);
    expect(day.expensesExAdvertising).toBe(200 + 20 + 30 + 10 + 25);
    expect(day.profit).toBe(700 - (200 + 20 + 30 + 10 + 25) - 40);
    expect(result.summary.otherFees).toBe(25);
  });
});

describe('profitMonths', () => {
  const day = (date: string, profit: number, flags: { profitKnown?: boolean; profitEstimateKnown?: boolean } = { profitKnown: true, profitEstimateKnown: true }) => ({
    date, orderedRevenue: 1_000_000, orderedUnits: 10, orderedOrders: 8, payout: 700_000, profit, ...flags,
  });

  it('складывает дни в календарные месяцы, новые сверху', () => {
    const months = profitMonths([
      day('2026-12-02', 300_000), day('2026-12-01', 200_000),
      day('2026-11-30', 100_000), day('2026-11-01', 50_000),
    ]);
    expect(months.map((month) => month.month)).toEqual(['2026-12', '2026-11']);
    expect(months[0]).toMatchObject({ from: '2026-12-01', to: '2026-12-02', days: 2, revenue: 2_000_000, units: 20, orders: 16, payout: 1_400_000, profit: 500_000, inputsKnown: true, final: true });
    expect(months[1]).toMatchObject({ from: '2026-11-01', to: '2026-11-30', days: 2, profit: 150_000 });
  });

  it('свежий день делает месяц нефинальным, но прибыль «на сейчас» остаётся', () => {
    const [month] = profitMonths([day('2026-12-22', 100_000, { profitKnown: false, profitEstimateKnown: true }), day('2026-12-21', 100_000)]);
    expect(month.inputsKnown).toBe(true);
    expect(month.final).toBe(false);
    expect(month.profit).toBe(200_000);
  });

  it('день без выплаты или себестоимости закрывает прибыль всего месяца, соседний месяц не трогает', () => {
    const months = profitMonths([
      day('2026-12-05', 100_000, { profitKnown: false, profitEstimateKnown: false }), day('2026-12-04', 100_000),
      day('2026-11-30', 100_000),
    ]);
    expect(months[0]).toMatchObject({ month: '2026-12', inputsKnown: false, final: false });
    expect(months[1]).toMatchObject({ month: '2026-11', inputsKnown: true, final: true });
  });

  it('день без отметок о полноте данных считается неизвестным', () => {
    const [month] = profitMonths([day('2026-12-05', 100_000, {})]);
    expect(month.inputsKnown).toBe(false);
    expect(month.final).toBe(false);
  });
});
