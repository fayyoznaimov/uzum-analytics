import { describe, expect, it, vi } from 'vitest';
import { CostsService } from '../costs.service';

describe('CostsService advertising rates', () => {
  it('uses the latest factual rate per product and marks an unobserved rate unknown', async () => {
    const product = (externalId: string) => ({ externalId, title: `Product ${externalId}` });
    const sku = (id: string, externalId: string, price: number) => ({
      id,
      externalId: `sku-${id}`,
      sellerSku: `seller-${id}`,
      barcode: null,
      color: null,
      size: null,
      stock: 1,
      price,
      product: product(externalId),
      costs: [],
    });
    const prisma = {
      shop: { findFirst: vi.fn().mockResolvedValue({ id: 'shop' }) },
      financialSettings: { findUnique: vi.fn().mockResolvedValue({ taxPercent: 1, marketplaceCommissionFallbackPercent: 0 }) },
      sku: { findMany: vi.fn().mockResolvedValue([sku('a', 'A', 100_000), sku('b', 'B', 200_000), sku('c', 'C', 300_000)]) },
      supplyItem: { findMany: vi.fn().mockResolvedValue([]) },
      marketplaceExpense: { findMany: vi.fn().mockResolvedValue([
        { productExternalId: 'A', serviceAt: new Date(Date.now() - 2_000), name: 'Sotuvdan foiz — 3%', raw: null },
        { productExternalId: 'A', serviceAt: new Date(Date.now() - 1_000), name: 'Sotuvdan foiz — 6%', raw: null },
        { productExternalId: 'B', serviceAt: new Date(Date.now() - 1_000), name: 'Процент за продажу — 5%', raw: null },
      ]) },
      orderItem: { findMany: vi.fn().mockResolvedValue([]) },
    } as any;

    const rows = await new CostsService(prisma).list();

    expect(rows.map((row) => ({ product: row.product, percent: row.advertisingPercent, amount: row.advertisingEstimate }))).toEqual([
      { product: 'Product A', percent: 6, amount: 6_000 },
      { product: 'Product B', percent: 5, amount: 10_000 },
      { product: 'Product C', percent: null, amount: null },
    ]);
    expect(rows.find((row) => row.product === 'Product C')?.marginEstimateKnown).toBe(false);
  });

  it('выключенный Буст заказов — 0; ТОП — по карточке кампании, сборы Uzum — процентом выручки магазина', async () => {
    const sku = (id: string, productId: string) => ({ id, externalId: `sku-${id}`, sellerSku: `seller-${id}`, barcode: null, color: null, size: null, stock: 1, price: 100_000, product: { externalId: productId, title: `Product ${productId}` }, costs: [{ amount: 40_000 }] });
    const sale = (productId: string, amount: number, quantity = 20) => ({ amount, quantity, returns: 0, marketplaceProductId: productId, sku: { product: { externalId: productId } } });
    const prisma = {
      shop: { findFirst: vi.fn().mockResolvedValue({ id: 'shop' }) },
      financialSettings: { findUnique: vi.fn().mockResolvedValue({ taxPercent: 1, marketplaceCommissionFallbackPercent: 20 }) },
      // 286528 в AD_CAMPAIGN_PRODUCT — кампания карточки 2197711; у карточки «без рекламы» кампании нет.
      sku: { findMany: vi.fn().mockResolvedValue([sku('a', '2197711'), sku('b', 'без рекламы')]) },
      product: { findMany: vi.fn().mockResolvedValue([{ externalId: '2197711', orderBoostStatus: 'PAUSED', orderBoostCheckedAt: new Date() }, { externalId: 'без рекламы', orderBoostStatus: 'PAUSED', orderBoostCheckedAt: new Date() }]) },
      supplyItem: { findMany: vi.fn().mockResolvedValue([]) },
      marketplaceExpense: { findMany: vi.fn().mockImplementation(async ({ where }: any) => where.code === 'У000120' ? [] : [
        { code: 'У000119', amount: 40_000, campaignExternalId: '286528' },
        { code: 'С000003', amount: 12_000, campaignExternalId: null },
        { code: 'C000007', amount: 8_000, campaignExternalId: null },
        // Логистика заказа уже в выплате, сбор за поставку — в «доставке поставки»: в сборы не идут.
        { code: 'logistics-volume', amount: 500_000, campaignExternalId: null },
        { code: 'У000101', amount: 170_000, campaignExternalId: null },
      ]) },
      orderItem: { findMany: vi.fn().mockImplementation(async ({ where }: any) => where.skuId ? [] : [sale('2197711', 500_000), sale('без рекламы', 1_500_000)]) },
    } as any;

    const [a, b] = await new CostsService(prisma).list();

    // 40 000 рекламы на 500 000 выручки своей карточки = 8 %, а не 2 % от всего магазина.
    expect({ percent: a.advertisingPercent, amount: a.advertisingEstimate, source: a.advertisingSource, known: a.marginEstimateKnown }).toEqual({ percent: 8, amount: 8_000, source: 'BOOST_OFF', known: true });
    expect({ percent: b.advertisingPercent, amount: b.advertisingEstimate }).toEqual({ percent: 0, amount: 0 });
    expect([a.topPromotionSpend, a.topPromotionRevenue, a.topPromotionUnits, a.topPromotionLowSales]).toEqual([40_000, 500_000, 20, false]);
    // Хранение и штраф: 20 000 на 2 000 000 выручки магазина = 1 % цены.
    expect([a.marketplaceFeesPercent, a.marketplaceFeesEstimate, b.marketplaceFeesEstimate]).toEqual([1, 1_000, 1_000]);
    // Выплата 80 000 (продаж нет: цена − 20 %) − товар 40 000 − налог 1 000 − реклама − сборы 1 000.
    expect([a.marginEstimate, b.marginEstimate]).toEqual([30_000, 38_000]);
  });

  it('выплата за штуку: возврат не делит её пополам, SKU без продаж считается по соседнему цвету', async () => {
    const sku = (id: string, price: number) => ({ id, productId: 'card', externalId: `sku-${id}`, sellerSku: `seller-${id}`, barcode: null, color: null, size: '60', stock: 2, price, raw: { commission: 25 }, product: { externalId: 'card', title: 'Халат' }, costs: [] });
    const prisma = {
      shop: { findFirst: vi.fn().mockResolvedValue({ id: 'shop' }) },
      financialSettings: { findUnique: vi.fn().mockResolvedValue({ taxPercent: 1, marketplaceCommissionFallbackPercent: 22 }) },
      sku: { findMany: vi.fn().mockResolvedValue([sku('sold', 200_000), sku('new', 180_000)]) },
      supplyItem: { findMany: vi.fn().mockResolvedValue([]) },
      marketplaceExpense: { findMany: vi.fn().mockResolvedValue([]) },
      orderItem: { findMany: vi.fn().mockImplementation(async ({ where }: any) => where.skuId ? [
        // Заказали две штуки, одну вернули: Uzum отдаёт выплату и логистику за одну.
        { skuId: 'sold', quantity: 2, amount: 400_000, returns: 1, order: { dateIssued: new Date(Date.now() - 86_400_000), grossRevenue: 400_000, payout: 142_000, logistics: 8_000, logisticsReported: true, returnedUnits: 1 } },
      ] : []) },
    } as any;

    const [sold, fresh] = await new CostsService(prisma).list();

    expect([sold.sellerPayout, sold.sellerPayoutSource, sold.sellerPayoutTotal]).toEqual([142_000, 'orders-api-current-price', 284_000]);
    // 180 000 − 25 % − 8 000 логистики соседнего цвета; раньше было «цена − 22 %» = 140 400.
    expect([fresh.sellerPayout, fresh.sellerPayoutSource, fresh.sellerPayoutFromSibling, fresh.sellerPayoutCommissionPercent, fresh.sellerPayoutLogistics]).toEqual([127_000, 'commission-logistics', true, 25, 8_000]);
  });

  it('архивные SKU не показывает, живым даёт карточку, цвет, размер, фото и код 1С', async () => {
    const productRaw = { previewImg: 'https://images.uzum.uz/card1/t_product_80_low.jpg', status: { value: 'IN_STOCK' }, skuList: [{ skuId: 'live' }, { skuId: 'old' }] };
    const sku = (id: string, sellerSku: string, archived: boolean, size: string) => ({
      id, externalId: id, sellerSku, barcode: null, color: null, size: null, stock: 0, price: 50_000, costs: [],
      code1c: '101', raw: { archived, previewImage: 'https://images.uzum.uz/grey1', characteristicsList: [
        { characteristicTitle: { ru: 'Цвет' }, characteristicValue: { ru: 'Серый' } },
        { characteristicTitle: { ru: 'Размер' }, characteristicValue: { ru: size } },
      ] },
      product: { externalId: '2898275', title: 'Banyo sochiq', raw: productRaw },
    });
    const prisma = {
      shop: { findFirst: vi.fn().mockResolvedValue({ id: 'shop' }) },
      financialSettings: { findUnique: vi.fn().mockResolvedValue({ taxPercent: 1, marketplaceCommissionFallbackPercent: 0 }) },
      sku: { findMany: vi.fn().mockResolvedValue([sku('old', 'FAYYOZ-J471-СЕРЫЙ-лицевой', true, '50х90'), sku('live', 'FAYYOZ-J471-СЕРЫЙ-лицево', false, 'Для лица (50 х 85 см)')]) },
      supplyItem: { findMany: vi.fn().mockResolvedValue([]) },
      marketplaceExpense: { findMany: vi.fn().mockResolvedValue([]) },
      orderItem: { findMany: vi.fn().mockResolvedValue([]) },
    } as any;

    const rows = await new CostsService(prisma).list();

    expect(rows.map(({ id, card, productExternalId, color, size, photo, cardPhoto, code1c }) => ({ id, card, productExternalId, color, size, photo, cardPhoto, code1c }))).toEqual([
      { id: 'live', card: 'J471', productExternalId: '2898275', color: 'Серый', size: 'Для лица (50×85 см)', photo: 'https://images.uzum.uz/grey1/t_product_240_low.jpg', cardPhoto: 'https://images.uzum.uz/card1/t_product_240_low.jpg', code1c: '101' },
    ]);
  });
});

describe('CostsService: себестоимость от цены компании в $', () => {
  const makePrisma = (skus: any[]) => {
    const tx = {
      sku: { update: vi.fn().mockResolvedValue({}) },
      skuCost: { updateMany: vi.fn().mockResolvedValue({}), create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      shop: { findFirst: vi.fn().mockResolvedValue({ id: 'shop' }) },
      supplierEntry: { findMany: vi.fn().mockResolvedValue([
        { type: 'PAYMENT', day: '2026-11-24', rate: 12_040, createdAt: new Date('2026-11-24T10:00:00Z') },
        { type: 'PAYMENT', day: '2026-12-07', rate: 12_091, createdAt: new Date('2026-12-07T10:00:00Z') },
      ]) },
      supplierItem: { findMany: vi.fn().mockResolvedValue([{ code: 3, title: 'лицевой', priceUsd: 1.86 }, { code: 1002, title: 'халат', priceUsd: 11.5 }]) },
      sku: { findMany: vi.fn().mockResolvedValue(skus) },
      $transaction: vi.fn().mockImplementation(async (run: any) => run(tx)),
    } as any;
    return { prisma, tx };
  };

  it('после новой оплаты переписывает только разошедшиеся суммы и переносит упаковку и доп. расходы', async () => {
    const { prisma, tx } = makePrisma([
      { id: 'a', sellerSku: 'A', supplierItemCode: 3, costs: [{ amount: 23_000, packagingCost: 500, warehouseLogisticsCost: 876, additionalCost: 100 }] },
      { id: 'b', sellerSku: 'B', supplierItemCode: 1002, costs: [{ amount: 139_047, packagingCost: 0, warehouseLogisticsCost: 0, additionalCost: 0 }] },
    ]);

    const result = await new CostsService(prisma).applyBoundCosts();

    expect(result).toMatchObject({ rate: 12_091, day: '2026-12-07', bound: 2, changes: [{ skuId: 'a', sellerSku: 'A', code: 3, priceUsd: 1.86, from: 23_000, to: 22_489 }] });
    expect(tx.skuCost.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.skuCost.create.mock.calls[0][0].data).toMatchObject({ skuId: 'a', amount: 22_489, packagingCost: 500, warehouseLogisticsCost: 876, additionalCost: 100, createdBy: 'usd-rate' });
  });

  it('сохранение: у привязанного SKU сумма берётся из цены в $ и курса, у ручного — присланная; неизвестный код не принимается', async () => {
    const { prisma, tx } = makePrisma([{ id: 'bound', supplierItemCode: 3 }, { id: 'manual', supplierItemCode: null }, { id: 'fresh', supplierItemCode: null }, { id: 'unbind', supplierItemCode: 3 }]);
    const service = new CostsService(prisma);

    await service.saveBulk([
      { skuId: 'bound', amount: 99_999, packagingCost: 300 },
      { skuId: 'manual', amount: 50_000 },
      { skuId: 'fresh', amount: 0, supplierItemCode: 1002 },
      { skuId: 'unbind', amount: 21_000, supplierItemCode: null },
    ]);

    expect(tx.skuCost.create.mock.calls.map(([call]: any) => [call.data.skuId, call.data.amount, call.data.packagingCost])).toEqual([
      ['bound', 22_489, 300], ['manual', 50_000, 0], ['fresh', 139_047, 0], ['unbind', 21_000, 0],
    ]);
    expect(tx.sku.update.mock.calls.map(([call]: any) => [call.where.id, call.data.supplierItemCode])).toEqual([['fresh', 1002], ['unbind', null]]);
    await expect(service.saveBulk([{ skuId: 'manual', amount: 1, supplierItemCode: 77 }])).rejects.toThrow('77');
  });
});
