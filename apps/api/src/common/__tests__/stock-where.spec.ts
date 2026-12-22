import { describe, expect, it } from 'vitest';
import { cardName, skuTraits, stockWhere, WhereInput } from '../stock-where';

const sku = (patch: Partial<WhereInput>): WhereInput => ({
  skuId: 's1', productId: 'p1', productExternalId: '100', sellerSku: 'SHOP-J471-СЕРЫЙ-микс', title: 'Полотенца', color: 'Серый', size: 'Комплект',
  accepted: 50, sold: 20, inOrders: 5, maybeReturning: 4, stock: 22, defective: 0, unitCost: null, ...patch,
});
const only = (patch: Partial<WhereInput>) => stockWhere([sku(patch)]).cards[0].rows[0];

describe('где сейчас штуки', () => {
  it('на стороне Uzum = на складе + ждут выкупа + едут обратно', () => {
    // 50 принято − 20 продано − 5 ждут − 22 на складе = 3 едут обратно.
    expect(only({})).toMatchObject({ stock: 22, waiting: 5, returning: 3, total: 30 });
  });

  it('едут обратно — не больше отменённого и возвращённого за месяц: остальное ищут в «Потерях»', () => {
    expect(only({ stock: 10 })).toMatchObject({ returning: 4, total: 19 });
    expect(only({ maybeReturning: 0 })).toMatchObject({ returning: 0, total: 27 });
  });

  it('брак показан отдельно и в «всего» не входит', () => {
    expect(only({ defective: 2 })).toMatchObject({ defective: 2, returning: 1, total: 28 });
  });

  it('продано больше, чем принято по накладным, — «не видно» (null), а не 0', () => {
    const { cards, summary } = stockWhere([sku({ accepted: 10 }), sku({ skuId: 's2', sellerSku: 'SHOP-J471-МЯТН-микс', color: 'Мятный' })]);
    const grey = cards[0].rows.find((row) => row.color === 'Серый')!;
    expect(grey).toMatchObject({ returning: null, total: 27 });
    expect(summary).toMatchObject({ returning: 3, returningUnknown: 1, total: 57 });
  });

  it('старый и новый артикул одного товара — одна строка', () => {
    const { cards } = stockWhere([
      sku({ skuId: 'old', sellerSku: 'SHOP-J471-СЕРЫЙ-лицевой', accepted: 0, sold: 12, inOrders: 0, stock: 0, maybeReturning: 0 }),
      sku({ skuId: 'new', sellerSku: 'SHOP-J471-СЕРЫЙ-лицево', accepted: 40, sold: 8, inOrders: 7, stock: 12, maybeReturning: 3 }),
    ]);
    expect(cards[0].rows).toHaveLength(1);
    expect(cards[0].rows[0]).toMatchObject({ skuId: 'new', stock: 12, waiting: 7, returning: 1, total: 20 });
  });

  it('карточки — по убыванию остатка с итогами; артикулы, которых не привозили, не показаны', () => {
    const { cards, summary } = stockWhere([
      sku({}),
      sku({ skuId: 's2', color: 'Мятный', sellerSku: 'SHOP-J471-МЯТН-микс', stock: 0, accepted: 25 }),
      sku({ skuId: 's3', productId: 'p2', sellerSku: 'SHOP-HALAT-БЕЛЫЙ-54', size: '54', stock: 100, accepted: 125 }),
      sku({ skuId: 's4', productId: 'p2', sellerSku: 'SHOP-HALAT-БЕЛЫЙ-48', size: '48', accepted: 0, sold: 0, inOrders: 0, stock: 0, maybeReturning: 0 }),
    ]);
    expect(cards.map((card) => [card.name, card.skus, card.stock, card.soldOut])).toEqual([['Халат', 1, 100, 0], ['J471', 2, 22, 1]]);
    expect(summary).toMatchObject({ stock: 122, waiting: 15, skus: 3, soldOut: 1 });
  });
});

describe('названия', () => {
  it('карточка — по коду в артикуле, незнакомый код остаётся как есть', () => {
    expect(cardName('SHOP-J538-РОЗОВ-лицевой')).toBe('J538 Сердечки');
    expect(cardName('SHOP-J999-СИНИЙ')).toBe('J999');
    expect(cardName('')).toBe('Без артикула');
  });

  it('цвет и размер — по-русски из характеристик Uzum', () => {
    const item = (title: string, value: string) => ({ characteristicTitle: { ru: title }, characteristicValue: { ru: value } });
    expect(skuTraits({ characteristicsList: [item('Цвет', 'Серый'), item('Размер', 'Для лица и тела (50 x90 sm + 70 x 140 см)')] }))
      .toEqual({ color: 'Серый', size: 'Для лица и тела (50×90 см + 70×140 см)' });
    expect(skuTraits(null)).toEqual({ color: null, size: null });
  });
});
