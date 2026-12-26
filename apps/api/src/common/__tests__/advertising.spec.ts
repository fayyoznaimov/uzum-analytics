import { describe, expect, it } from 'vitest';
import { advertisingEstimate, advertisingEstimateAt, advertisingRateAt, advertisingRateTimeline, baseAdvertisingCode, boostStateMap, isOtherMarketplaceFee, latestAdvertisingRates, parseAdvertisingEffectiveAt, parseAdvertisingPercent, skuAdvertisingPercent, topPromotionByProduct, topPromotionPercent } from '../advertising';

describe('advertising facts', () => {
  it('parses the rate from Russian and Uzbek Uzum descriptions', () => {
    expect(parseAdvertisingPercent('Оплата Буста заказов. Процент за продажу — 3,5%.')).toBe(3.5);
    expect(parseAdvertisingPercent('Buyurtmalarni ko‘paytirish. Sotuvdan foiz — 6%. Namoyish — 2026-08-17')).toBe(6);
    expect(parseAdvertisingPercent('changed wording, 5%')).toBe(5);
    expect(parseAdvertisingPercent('Sotuvdan foiz — 6%', { promotionPercent: null })).toBe(6);
    expect(parseAdvertisingPercent('Sotuvdan foiz — 6%', { percent: '' })).toBe(6);
  });

  it('prefers the latest observed rate independently for every product', () => {
    const now = new Date('2026-08-19T20:00:00Z');
    const rates = latestAdvertisingRates([
      { productExternalId: 'A', serviceAt: '2026-08-10T10:00:00Z', name: 'Sotuvdan foiz — 3%' },
      { productExternalId: 'A', serviceAt: '2026-08-18T10:00:00Z', name: 'Sotuvdan foiz — 6%' },
      { productExternalId: 'B', serviceAt: '2026-08-17T10:00:00Z', name: 'Sotuvdan foiz — 5%' },
      { productExternalId: 'OLD', serviceAt: '2026-06-01T10:00:00Z', name: 'Sotuvdan foiz — 9%' },
    ], { now, lookbackDays: 30 });

    expect(rates.get('A')?.percent).toBe(6);
    expect(rates.get('B')?.percent).toBe(5);
    expect(rates.has('OLD')).toBe(false);
  });

  it('dates a rate by the Uzum display day instead of the later debit day', () => {
    const displayAt = parseAdvertisingEffectiveAt(
      'Sotuvdan foiz — 6%. Namoyish — 2026-05-27',
    );
    expect(displayAt?.toISOString()).toBe('2026-05-26T19:00:00.000Z');

    const timeline = advertisingRateTimeline([{
      productExternalId: 'A',
      serviceAt: '2026-08-19T14:49:43Z',
      name: 'Sotuvdan foiz — 6%. Namoyish — 2026-05-27',
    }]);
    expect(advertisingEstimateAt(
      [{ productExternalId: 'A', amount: 100_000 }],
      timeline,
      new Date('2026-05-27T10:00:00+05:00'),
    ).amount).toBe(6_000);
    expect(advertisingEstimateAt(
      [{ productExternalId: 'A', amount: 100_000 }],
      timeline,
      new Date('2026-08-19T10:00:00+05:00'),
    ).coveredRevenue).toBe(0);
  });

  it('breaks equal serviceAt ties by createdAt and id independently of input order', () => {
    const now = new Date('2026-08-19T20:00:00Z');
    const expenses = [
      { id: 'z', productExternalId: 'A', serviceAt: '2026-08-18T10:00:00Z', createdAt: '2026-08-18T11:00:00Z', name: 'Sotuvdan foiz вЂ” 3%' },
      { id: 'a', productExternalId: 'A', serviceAt: '2026-08-18T10:00:00Z', createdAt: '2026-08-18T12:00:00Z', name: 'Sotuvdan foiz вЂ” 5%' },
      { id: 'b', productExternalId: 'A', serviceAt: '2026-08-18T10:00:00Z', createdAt: '2026-08-18T12:00:00Z', name: 'Sotuvdan foiz вЂ” 6%' },
    ];

    for (const input of [expenses, [...expenses].reverse()]) {
      const rate = latestAdvertisingRates(input, { now }).get('A');
      expect(rate).toMatchObject({ percent: 6, id: 'b' });

      const timeline = advertisingRateTimeline(input);
      expect(advertisingEstimateAt(
        [{ productExternalId: 'A', amount: 100_000 }],
        timeline,
        new Date('2026-08-18T10:00:00Z'),
      ).amount).toBe(6_000);
    }
  });

  it('does not assign one default rate to products without an observed fact', () => {
    const rates = new Map([
      ['A', { productExternalId: 'A', percent: 6, observedAt: new Date('2026-08-18') }],
      ['B', { productExternalId: 'B', percent: 5, observedAt: new Date('2026-08-18') }],
    ]);
    const estimate = advertisingEstimate([
      { productExternalId: 'A', amount: 100_000 },
      { productExternalId: 'B', amount: 200_000 },
      { productExternalId: 'NO_FACT', amount: 300_000 },
    ], rates);

    expect(estimate.amount).toBe(16_000);
    expect(estimate.coveredRevenue).toBe(300_000);
    expect(estimate.totalRevenue).toBe(600_000);
    expect(estimate.effectivePercent).toBeCloseTo(2.666666, 5);
  });

  it('normalizes product ids before looking up current rates', () => {
    const rates = new Map([
      ['A', { productExternalId: 'A', percent: 6, observedAt: new Date('2026-08-18') }],
    ]);

    expect(advertisingEstimate([
      { productExternalId: '  A  ', amount: 100_000 },
    ], rates)).toMatchObject({ amount: 6_000, coveredRevenue: 100_000 });
  });

  it('normalizes advertising refund codes without losing their kind', () => {
    expect(baseAdvertisingCode('return-У000119')).toBe('У000119');
    expect(baseAdvertisingCode('return-У000120')).toBe('У000120');
  });

  it('uses the rate that was observed at the order date instead of rewriting history', () => {
    const timeline = advertisingRateTimeline([
      { productExternalId: 'A', serviceAt: '2026-07-01T10:00:00Z', name: 'Sotuvdan foiz — 3%' },
      { productExternalId: 'A', serviceAt: '2026-08-01T10:00:00Z', name: 'Sotuvdan foiz — 6%' },
    ]);
    expect(advertisingEstimateAt([{ productExternalId: 'A', amount: 100_000 }], timeline, new Date('2026-07-15T10:00:00Z')).amount).toBe(3_000);
    expect(advertisingEstimateAt([{ productExternalId: 'A', amount: 100_000 }], timeline, new Date('2026-08-15T10:00:00Z')).amount).toBe(6_000);
    expect(advertisingEstimateAt([{ productExternalId: 'A', amount: 100_000 }], timeline, new Date('2026-10-15T10:00:00Z')).coveredRevenue).toBe(0);
  });
});

describe('буст заказов на паузе (владелец 09.11.2026)', () => {
  const at = (iso: string) => new Date(`${iso}T15:00:00+05:00`);
  const expense = (product: string, shown: string) => ({
    productExternalId: product,
    serviceAt: at('2026-11-09'),
    name: `Buyurtmalarni ko‘paytirish to‘lovi, tovar IDsi — ${product}. Xaridor tovarni olganida 2076 so‘m yechib oldik, sana — 2026-11-09. Sotuvdan foiz — 3%. Namoyish — ${shown}`,
  });
  const checked = new Date('2026-11-09T10:00:00+05:00');
  const paused = boostStateMap([{ externalId: '2197711', orderBoostStatus: 'PAUSED', orderBoostCheckedAt: checked }], new Date('2026-11-09T11:00:00+05:00'));

  it('на паузе ставка покрывает заказы только до конца дня последнего показа', () => {
    const timeline = advertisingRateTimeline([expense('2197711', '2026-11-03')]);
    expect(advertisingRateAt(timeline, '2197711', at('2026-11-03'), { boostState: paused })?.percent).toBe(3);
    expect(advertisingRateAt(timeline, '2197711', at('2026-11-04'), { boostState: paused })).toBeNull();
    // без статуса — как раньше: ставка живёт 30 дней
    expect(advertisingRateAt(timeline, '2197711', at('2026-11-08'))?.percent).toBe(3);
  });

  it('заказ после паузы: реклама известна и равна нулю, а не «не рассчитана»', () => {
    const timeline = advertisingRateTimeline([expense('2197711', '2026-11-03')]);
    const estimate = advertisingEstimateAt([{ amount: 59_000, productExternalId: '2197711' }], timeline, at('2026-11-08'), { boostState: paused });
    expect(estimate).toMatchObject({ amount: 0, coveredRevenue: 59_000, totalRevenue: 59_000 });
    const before = advertisingEstimateAt([{ amount: 59_000, productExternalId: '2197711' }], timeline, at('2026-11-03'), { boostState: paused });
    expect(before.amount).toBeCloseTo(1_770, 0);
  });

  it('на паузе текущая ставка товара пропадает; устаревший статус кабинета не учитывается', () => {
    const rates = latestAdvertisingRates([expense('2197711', '2026-11-03')], { now: at('2026-11-09'), boostState: paused });
    expect(rates.has('2197711')).toBe(false);
    const stale = boostStateMap([{ externalId: '2197711', orderBoostStatus: 'PAUSED', orderBoostCheckedAt: new Date('2026-11-08T10:00:00+05:00') }], new Date('2026-11-09T11:00:00+05:00'));
    expect(stale.size).toBe(0);
    const active = boostStateMap([{ externalId: '2197711', orderBoostStatus: 'ACTIVE', orderBoostCheckedAt: checked }], new Date('2026-11-09T11:00:00+05:00'));
    expect(latestAdvertisingRates([expense('2197711', '2026-11-03')], { now: at('2026-11-09'), boostState: active }).get('2197711')?.percent).toBe(3);
  });
});

describe('реклама в оценке себестоимости SKU', () => {
  it('ТОП — процент выручки магазина; без выручки и с расходом — неизвестен', () => {
    expect(topPromotionPercent(4_000, 100_000)).toBe(4);
    expect(topPromotionPercent(0, 0)).toBe(0);
    expect(topPromotionPercent(500, 0)).toBeNull();
  });

  it('выключенный Буст заказов — известный 0, а не «нет ставки»', () => {
    expect(skuAdvertisingPercent(null, true, 4)).toEqual({ percent: 4, orderBoost: 0, top: 4, source: 'BOOST_OFF' });
  });

  it('последняя ставка товара складывается с ТОП', () => {
    expect(skuAdvertisingPercent(6, false, 4)).toEqual({ percent: 10, orderBoost: 6, top: 4, source: 'UZUM_EXPENSE' });
  });

  it('без ставки и без статуса кабинета — неизвестно, 0 не подставляется', () => {
    expect(skuAdvertisingPercent(undefined, false, 4).percent).toBeNull();
    expect(skuAdvertisingPercent(null, true, null).percent).toBeNull();
  });

  it('ТОП по карточкам: расход кампании делится на выручку её карточки, а не магазина', () => {
    const top = topPromotionByProduct(
      [
        { campaignExternalId: '1', amount: 80_000 }, { campaignExternalId: '1', amount: -8_000 },
        { campaignExternalId: '2', amount: 20_000 }, { campaignExternalId: '3', amount: 5_000 },
      ],
      { '1': 'плед', '2': 'полотенце', '3': 'новинка' },
      new Map([['плед', 900_000], ['полотенце', 2_000_000], ['без рекламы', 100_000]]),
    );

    expect(top.percentFor('плед')).toBe(8);
    expect(top.basisFor('плед')).toEqual({ spend: 72_000, revenue: 900_000, units: null, lowSales: false });
    expect(top.percentFor('полотенце')).toBe(1);
    expect(top.percentFor('без рекламы')).toBe(0);
    // Расход есть, выкупов нет — процент неизвестен, а не 0.
    expect(top.percentFor('новинка')).toBeNull();
    expect(top.unknownCampaigns).toEqual([]);
  });

  it('ТОП по карточкам: у карточки на запуске (выкупов меньше порога) берётся средняя по магазину, а не её шум', () => {
    const top = topPromotionByProduct(
      [{ campaignExternalId: '1', amount: 60_000 }, { campaignExternalId: '2', amount: 76_000 }, { campaignExternalId: '3', amount: 14_000 }],
      { '1': 'полотенце', '2': 'новинка', '3': 'без выкупов' },
      new Map([['полотенце', 2_900_000], ['новинка', 100_000], ['тихая', 50_000]]),
      { unitsByProduct: new Map([['полотенце', 40], ['новинка', 2], ['тихая', 1]]) },
    );

    // 76 000 рекламы на две продажи — это 76 % выручки; на остаток идёт средняя магазина: 150 000 / 3 050 000.
    expect(top.percentFor('новинка')).toBeCloseTo(4.918, 3);
    expect(top.basisFor('новинка')).toEqual({ spend: 76_000, revenue: 100_000, units: 2, lowSales: true });
    // Расход есть, выкупов нет вовсе — тоже средняя, а не «неизвестно».
    expect(top.percentFor('без выкупов')).toBeCloseTo(4.918, 3);
    // Мало продаж, но и рекламы нет — это известный ноль.
    expect(top.percentFor('тихая')).toBe(0);
    expect(top.basisFor('тихая').lowSales).toBe(false);
    expect(top.percentFor('полотенце')).toBeCloseTo(60_000 / 2_900_000 * 100, 6);
  });

  it('ТОП по карточкам: кампания без привязки делится на все карточки и называется', () => {
    const top = topPromotionByProduct(
      [{ campaignExternalId: '1', amount: 60_000 }, { campaignExternalId: '99', amount: 30_000 }, { campaignExternalId: null, amount: 0 }],
      { '1': 'плед' },
      new Map([['плед', 1_000_000], ['полотенце', 2_000_000]]),
    );

    expect(top.sharedPercent).toBe(1);
    expect(top.percentFor('плед')).toBe(7);
    expect(top.percentFor('полотенце')).toBe(1);
    expect(top.unknownCampaigns).toEqual(['99']);
  });

  it('прочие сборы Uzum — всё, кроме рекламы, логистики заказа, сбора за поставку и переноса баланса', () => {
    expect(['С000003', 'C000007', 'С000004', 'У00015', 'У000050', null].map(isOtherMarketplaceFee)).toEqual([true, true, true, true, true, true]);
    expect(['У000119', 'return-У000119', 'У000120', 'logistics-volume', 'return-logistics-volume', 'У000101', 'BALANCE_CORRECTION'].map(isOtherMarketplaceFee))
      .toEqual([false, false, false, false, false, false, false]);
  });
});
