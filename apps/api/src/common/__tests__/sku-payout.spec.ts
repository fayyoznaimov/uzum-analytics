import { describe, expect, it } from 'vitest';
import { selectCurrentSkuPayout } from '../sku-payout';

describe('selectCurrentSkuPayout', () => {
  it('uses the latest positive payout sold at the current price', () => {
    const result = selectCurrentSkuPayout(69_200, [
      { issuedAt: new Date('2026-08-02'), itemGross: 59_000, orderGross: 59_000, orderPayout: 40_270, quantity: 1 },
      { issuedAt: new Date('2026-07-29'), itemGross: 69_200, orderGross: 69_200, orderPayout: 48_226, quantity: 1 },
      { issuedAt: new Date('2026-07-20'), itemGross: 69_200, orderGross: 69_200, orderPayout: 47_000, quantity: 1 },
    ], 0);

    expect(result.amount).toBe(48_226);
    expect(result.source).toBe('orders-api-current-price');
    expect(result.sourcePrice).toBe(69_200);
  });

  it('never lets reported zero payouts reduce the displayed payout', () => {
    const result = selectCurrentSkuPayout(69_200, [
      { issuedAt: new Date('2026-08-01'), itemGross: 69_200, orderGross: 69_200, orderPayout: 0, quantity: 1 },
      { issuedAt: new Date('2026-07-29'), itemGross: 69_200, orderGross: 69_200, orderPayout: 48_226, quantity: 1 },
    ], 0);

    expect(result.amount).toBe(48_226);
  });

  it('uses the latest factual unit payout when the current price has no matching sale', () => {
    const result = selectCurrentSkuPayout(70_000, [
      { issuedAt: new Date('2026-08-02'), itemGross: 118_000, orderGross: 118_000, orderPayout: 80_540, quantity: 2 },
    ], 0);

    expect(result.amount).toBe(40_270);
    expect(result.source).toBe('orders-api-latest-price');
    expect(result.sourcePrice).toBe(59_000);
  });

  it('uses the configured fallback only when no positive payout exists', () => {
    const result = selectCurrentSkuPayout(100_000, [], 20);
    expect(result).toMatchObject({ amount: 80_000, source: 'fallback', sourcePrice: null });
  });

  const now = new Date('2026-12-26T12:00:00+05:00');

  it('частичный возврат: выплата делится на выкупленные штуки, а не на заказанные', () => {
    // Заказ из двух штук, одну вернули: сумма заказа — за две, выплата и логистика Uzum — уже за одну.
    const result = selectCurrentSkuPayout(200_000, [
      { issuedAt: new Date('2026-12-25'), itemGross: 400_000, orderGross: 400_000, orderPayout: 142_000, quantity: 2, returnedUnits: 1, orderLogistics: 8_000 },
    ], 22, { now });

    expect(result).toMatchObject({ amount: 142_000, source: 'orders-api-current-price', sourcePrice: 200_000, logistics: 8_000 });
  });

  it('заказ, который вернули целиком, выплату не задаёт', () => {
    const result = selectCurrentSkuPayout(200_000, [
      { issuedAt: new Date('2026-12-25'), itemGross: 200_000, orderGross: 200_000, orderPayout: 142_000, quantity: 1, returnedUnits: 1 },
    ], 20, { now });

    expect(result.source).toBe('fallback');
  });

  it('цена изменилась: выплата считается для новой цены — комиссия кабинета и логистика последней продажи', () => {
    const result = selectCurrentSkuPayout(160_000, [
      { issuedAt: new Date('2026-12-25'), itemGross: 180_000, orderGross: 180_000, orderPayout: 131_500, quantity: 1, orderLogistics: 8_000 },
    ], 22, { now, commissionPercent: 22.5 });

    // 160 000 − 22,5 % − 8 000, а не 131 500 от прежней цены.
    expect(result).toMatchObject({ amount: 116_000, source: 'commission-logistics', commissionPercent: 22.5, logistics: 8_000, fromSibling: false, sourcePrice: 180_000 });
  });

  it('у SKU не было продаж: логистика берётся у соседнего цвета того же размера', () => {
    const result = selectCurrentSkuPayout(50_000, [
      { issuedAt: new Date('2026-12-24'), itemGross: 50_000, orderGross: 50_000, orderPayout: 33_500, quantity: 1, orderLogistics: 5_750, sibling: true },
    ], 22, { now, commissionPercent: 21.5 });

    // Раньше было «цена − 22 %» = 39 000: без логистики и с чужим процентом.
    expect(result).toMatchObject({ amount: 33_500, source: 'commission-logistics', fromSibling: true });
  });

  it('без комиссии кабинета процент берётся из той же продажи', () => {
    const result = selectCurrentSkuPayout(120_000, [
      { issuedAt: new Date('2026-12-20'), itemGross: 100_000, orderGross: 100_000, orderPayout: 70_000, quantity: 1, orderLogistics: 7_500 },
    ], 0, { now });

    // (100 000 − 70 000 − 7 500) / 100 000 = 22,5 %.
    expect(result).toMatchObject({ amount: 85_500, source: 'commission-logistics', commissionPercent: 22.5 });
  });

  it('давняя продажа по текущей цене уступает расчёту, свежая — нет; чужая продажа фактом не считается', () => {
    const old = { issuedAt: new Date('2026-09-01'), itemGross: 100_000, orderGross: 100_000, orderPayout: 78_000, quantity: 1 };
    const recent = { issuedAt: new Date('2026-12-20'), itemGross: 90_000, orderGross: 90_000, orderPayout: 62_250, quantity: 1, orderLogistics: 7_500 };

    expect(selectCurrentSkuPayout(100_000, [old, recent], 0, { now, commissionPercent: 22.5 })).toMatchObject({ amount: 70_000, source: 'commission-logistics' });
    expect(selectCurrentSkuPayout(90_000, [old, recent], 0, { now, commissionPercent: 22.5 })).toMatchObject({ amount: 62_250, source: 'orders-api-current-price' });
    // Без логистики расчёта нет — остаётся давний факт по этой же цене.
    expect(selectCurrentSkuPayout(100_000, [old], 0, { now, commissionPercent: 22.5 })).toMatchObject({ amount: 78_000, source: 'orders-api-current-price' });
    // Продажа соседа без логистики ничего не даёт.
    expect(selectCurrentSkuPayout(100_000, [{ ...old, sibling: true }], 20, { now }).source).toBe('fallback');
  });
});
