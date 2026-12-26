import { describe, expect, it } from 'vitest';
import { boundCostAmount, boundCostChanges, latestPaymentRate } from '../cost-binding';

describe('себестоимость от цены компании в $', () => {
  it('курс — последней оплаты: поздний день, в один день — записанная позже; приход и оплата без курса не считаются', () => {
    const rate = latestPaymentRate([
      { type: 'PAYMENT', day: '2026-11-24', rate: 12_040, createdAt: new Date('2026-11-24T10:00:00Z') },
      { type: 'PAYMENT', day: '2026-12-07', rate: 12_050, createdAt: new Date('2026-12-07T08:00:00Z') },
      { type: 'PAYMENT', day: '2026-12-07', rate: '12091', createdAt: new Date('2026-12-07T09:00:00Z') },
      { type: 'RECEIPT', day: '2026-12-11', rate: null },
      { type: 'PAYMENT', day: '2026-12-20', rate: 0 },
    ]);

    expect(rate).toEqual({ rate: 12_091, day: '2026-12-07' });
    expect(latestPaymentRate([{ type: 'RECEIPT', day: '2026-12-11', rate: null }])).toBeNull();
  });

  it('сумма = цена в $ × курс до целого сума; без цены или курса — неизвестно, а не 0', () => {
    expect(boundCostAmount(1.86, 12_091)).toBe(22_489);
    expect(boundCostAmount('11.5', 12_091)).toBe(139_047);
    expect(boundCostAmount(null, 12_091)).toBeNull();
    expect(boundCostAmount(0, 12_091)).toBeNull();
    expect(boundCostAmount(1.86, null)).toBeNull();
  });

  it('переписываются только привязанные SKU, у которых сумма разошлась с ценой компании', () => {
    const changes = boundCostChanges(
      [
        { skuId: 'расходится', supplierItemCode: 3, amount: 23_000 },
        { skuId: 'уже верно', supplierItemCode: 3, amount: 22_489 },
        { skuId: 'без себестоимости', supplierItemCode: 14, amount: null },
        { skuId: 'ручная', supplierItemCode: null, amount: 50_000 },
        { skuId: 'товар без цены в $', supplierItemCode: 5, amount: 30_000 },
        { skuId: 'кода нет в номенклатуре', supplierItemCode: 999, amount: 30_000 },
      ],
      new Map<number, number | null>([[3, 1.86], [14, 1.32], [5, null]]),
      12_091,
    );

    expect(changes).toEqual([
      { skuId: 'расходится', code: 3, priceUsd: 1.86, from: 23_000, to: 22_489 },
      { skuId: 'без себестоимости', code: 14, priceUsd: 1.32, from: null, to: 15_960 },
    ]);
    expect(boundCostChanges([{ skuId: 'a', supplierItemCode: 3, amount: 23_000 }], new Map([[3, 1.86]]), null)).toEqual([]);
  });
});
