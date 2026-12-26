import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { AD_CAMPAIGN_PRODUCT } from '../../common/ad-ladder-plan';
import { baseAdvertisingCode, boostKnownOff, isOtherMarketplaceFee, latestAdvertisingRates, skuAdvertisingPercent, TOP_PROMOTION_CODE, topPromotionByProduct, topPromotionPercent } from '../../common/advertising';
import { loadBoostState } from '../../common/boost-state';
import { boundCostAmount, boundCostChanges, latestPaymentRate } from '../../common/cost-binding';
import { tashkentKey } from '../../common/period';
import { PrismaService } from '../../common/prisma.service';
import { isArchivedSku } from '../../common/sku-archive';
import { selectCurrentSkuPayout, SkuPayoutObservation } from '../../common/sku-payout';
import { cardName, skuTraits } from '../../common/stock-where';
import { uzumPhoto } from '../../common/uzum-photo';

@Injectable()
export class CostsService {
  private readonly logger = new Logger(CostsService.name);

  constructor(private prisma: PrismaService) {}

  private async activeShop() {
    const shop = await this.prisma.shop.findFirst({ where: { isActive: true } });
    if (!shop) throw new BadRequestException('Активный магазин не найден');
    return shop;
  }

  async list(search?: string) {
    const shop = await this.activeShop();
    const settings = await this.prisma.financialSettings.findUnique({ where: { shopId: shop.id } });
    const taxPercent = Number(settings?.taxPercent ?? 1);
    const marketplaceCommissionFallbackPercent = Number(settings?.marketplaceCommissionFallbackPercent ?? 0);
    const found = await this.prisma.sku.findMany({
      where: {
        product: { shopId: shop.id },
        ...(search ? { OR: [
          { sellerSku: { contains: search, mode: 'insensitive' as const } },
          { barcode: { contains: search, mode: 'insensitive' as const } },
          { code1c: { contains: search } },
          { product: { title: { contains: search, mode: 'insensitive' as const } } },
        ] } : {}),
      },
      include: { product: true, costs: { where: { validTo: null }, orderBy: { validFrom: 'desc' }, take: 1 } },
      orderBy: [{ product: { title: 'asc' } }, { sellerSku: 'asc' }],
    });
    const rows = found.filter((sku) => !isArchivedSku({ externalId: sku.externalId, stock: sku.stock, raw: sku.raw, productRaw: sku.product.raw }));
    const supplyItems = await this.prisma.supplyItem.findMany({
      where: { skuId: { in: rows.map((sku) => sku.id) }, supply: { logisticsCost: { gt: 0 } } },
      include: { supply: { include: { items: true } } },
    });
    const recentBoostExpenses = await this.prisma.marketplaceExpense.findMany({
      where: {
        shopId: shop.id,
        code: 'У000120',
        type: 'OUTCOME',
        productExternalId: { not: null },
        serviceAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
      },
      select: { id: true, productExternalId: true, serviceAt: true, createdAt: true, name: true, raw: true },
    });
    const boostState = await loadBoostState(this.prisma);
    const advertisingRates = latestAdvertisingRates(recentBoostExpenses, { boostState });
    // Окно — 28 полных дней до вчерашнего (вчерашний расход Uzum публикует только наутро). «Буст в ТОП» —
    // расход кампании к выручке её карточки; хранение, штрафы и прочие сборы Uzum — к выручке магазина.
    const dayStart = (offset: number) => new Date(`${tashkentKey(new Date(Date.now() + offset * 86_400_000))}T00:00:00+05:00`);
    const topFrom = dayStart(-29);
    const topTo = dayStart(-1);
    const [windowExpenses, windowSales] = await Promise.all([
      this.prisma.marketplaceExpense.findMany({
        where: { shopId: shop.id, serviceAt: { gte: topFrom, lt: topTo } },
        select: { code: true, amount: true, campaignExternalId: true },
      }),
      this.prisma.orderItem.findMany({
        where: { order: { shopId: shop.id, issuedAt: { gte: topFrom, lt: topTo }, state: { not: 'CANCELED' }, payout: { gt: 0 } } },
        select: { amount: true, quantity: true, returns: true, marketplaceProductId: true, sku: { select: { product: { select: { externalId: true } } } } },
      }),
    ]);
    const revenueByProduct = new Map<string, number>();
    const unitsByProduct = new Map<string, number>();
    let shopRevenue = 0;
    for (const item of windowSales) {
      const amount = Number(item.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const product = String(item.sku?.product?.externalId ?? item.marketplaceProductId ?? '');
      revenueByProduct.set(product, (revenueByProduct.get(product) ?? 0) + amount);
      unitsByProduct.set(product, (unitsByProduct.get(product) ?? 0) + Math.max(0, Number(item.quantity || 0) - Number(item.returns || 0)));
      shopRevenue += amount;
    }
    const expenseAmount = (row: { amount: unknown }) => { const amount = Number(row.amount); return Number.isFinite(amount) ? amount : 0; };
    const top = topPromotionByProduct(
      windowExpenses.filter((row) => baseAdvertisingCode(row.code) === TOP_PROMOTION_CODE).map((row) => ({ campaignExternalId: row.campaignExternalId, amount: expenseAmount(row) })),
      AD_CAMPAIGN_PRODUCT,
      revenueByProduct,
      { unitsByProduct },
    );
    if (top.unknownCampaigns.length) this.logger.warn(`Кампании «Буста в ТОП» без привязки к карточке (AD_CAMPAIGN_PRODUCT): ${top.unknownCampaigns.join(', ')} — расход разделён на все карточки`);
    const marketplaceFeesPercent = topPromotionPercent(
      windowExpenses.filter((row) => isOtherMarketplaceFee(row.code)).reduce((sum, row) => sum + expenseAmount(row), 0),
      shopRevenue,
    );
    const supplyAllocation = new Map<string, { amount: number; units: number }>();
    for (const item of supplyItems) {
      if (!item.skuId) continue;
      const supplyUnits = item.supply.items.reduce((sum, row) => sum + (row.acceptedQuantity || row.plannedQuantity), 0);
      const units = item.acceptedQuantity || item.plannedQuantity;
      if (!supplyUnits || !units) continue;
      const current = supplyAllocation.get(item.skuId) || { amount: 0, units: 0 };
      current.amount += Number(item.supply.logisticsCost) * units / supplyUnits;
      current.units += units;
      supplyAllocation.set(item.skuId, current);
    }
    // Продажи за год, только нужные поля: до 26.12.2026 брались 5000 последних строк с полным заказом,
    // и SKU с давними продажами оставался без выплаты.
    const orderItems = await this.prisma.orderItem.findMany({
      where: { skuId: { in: rows.map((sku) => sku.id) }, order: { payoutReported: true, state: { not: 'CANCELED' }, dateIssued: { gte: new Date(Date.now() - 365 * 86_400_000) } } },
      select: { skuId: true, quantity: true, amount: true, returns: true, order: { select: { dateIssued: true, grossRevenue: true, payout: true, logistics: true, logisticsReported: true, returnedUnits: true } } },
      // Порядок закреплён: из двух продаж одного дня всегда берётся одна и та же.
      orderBy: [{ order: { dateIssued: 'desc' } }, { id: 'desc' }],
    });
    // Цвета одной карточки и одного размера: комиссия и логистика Uzum у них одинаковые, поэтому SKU
    // без своих продаж берёт логистику у соседа.
    const sizeGroup = (sku: (typeof rows)[number]): string => `${sku.productId ?? sku.product.externalId}|${sku.size || skuTraits(sku.raw).size || ''}`;
    const groupBySku = new Map<string, string>(rows.map((sku): [string, string] => [sku.id, sizeGroup(sku)]));
    const payoutByGroup = new Map<string, Array<SkuPayoutObservation & { skuId: string }>>();
    for (const item of orderItems) {
      if (!item.skuId || !item.quantity) continue;
      const group = groupBySku.get(item.skuId);
      if (!group) continue;
      const orderGross = Number(item.order.grossRevenue);
      const orderPayout = Number(item.order.payout);
      const itemGross = Number(item.amount);
      if (orderGross <= 0 || orderPayout <= 0 || orderPayout > orderGross || itemGross <= 0) continue;
      const current = payoutByGroup.get(group) || [];
      current.push({
        skuId: item.skuId, issuedAt: item.order.dateIssued, itemGross, orderGross, orderPayout, quantity: item.quantity,
        returnedUnits: Math.min(item.quantity, Math.max(0, Number(item.returns) || 0, Number(item.order.returnedUnits) || 0)),
        orderLogistics: item.order.logisticsReported ? Number(item.order.logistics) : null,
      });
      payoutByGroup.set(group, current);
    }
    return rows.map((sku) => {
      const traits = skuTraits(sku.raw);
      const price = Number(sku.price || 0);
      const cost = Number(sku.costs[0]?.amount || 0);
      const packagingCost = Number(sku.costs[0]?.packagingCost || 0);
      const allocated = supplyAllocation.get(sku.id);
      const warehouseLogisticsCost = allocated?.units ? allocated.amount / allocated.units : Number(sku.costs[0]?.warehouseLogisticsCost || 0);
      const additionalCost = Number(sku.costs[0]?.additionalCost || 0);
      const taxEstimate = price * taxPercent / 100;
      const advertisingRate = advertisingRates.get(sku.product.externalId);
      const advertising = skuAdvertisingPercent(advertisingRate?.percent, boostKnownOff(sku.product.externalId, boostState), top.percentFor(sku.product.externalId));
      // Имя поля прежнее, для экрана: «процент рекламы известен».
      const orderBoostEnabled = advertising.percent !== null;
      const topBasis = top.basisFor(sku.product.externalId);
      const advertisingEstimate = advertising.percent === null ? null : price * advertising.percent / 100;
      const marketplaceFeesEstimate = marketplaceFeesPercent === null ? null : price * marketplaceFeesPercent / 100;
      const marketplaceCommissionEstimate = 0;
      const payout = selectCurrentSkuPayout(
        price,
        (payoutByGroup.get(groupBySku.get(sku.id) ?? '') || []).map((row) => ({ ...row, sibling: row.skuId !== sku.id })),
        marketplaceCommissionFallbackPercent,
        { commissionPercent: Number((sku.raw as any)?.commission) },
      );
      const sellerPayout = payout.amount;
      const fullCostEstimate = advertisingEstimate === null || marketplaceFeesEstimate === null
        ? null
        : cost + packagingCost + warehouseLogisticsCost + additionalCost + taxEstimate + advertisingEstimate + marketplaceFeesEstimate;
      return {
        id: sku.id,
        externalId: sku.externalId,
        sellerSku: sku.sellerSku,
        barcode: sku.barcode,
        product: sku.product.title,
        // Экран собирает SKU по карточкам: ключ — ID карточки, имя — как её называет владелец.
        productExternalId: sku.product.externalId,
        card: cardName(sku.sellerSku ?? ''),
        // Главное фото цвета и фото карточки; код — номенклатура 1С фабрики.
        photo: uzumPhoto((sku.raw as any)?.previewImage),
        cardPhoto: uzumPhoto((sku.product.raw as any)?.previewImg ?? (sku.product.raw as any)?.image),
        code1c: sku.code1c ?? null,
        color: sku.color || traits.color,
        size: sku.size || traits.size,
        stock: sku.stock,
        price,
        cost,
        packagingCost,
        warehouseLogisticsCost,
        additionalCost,
        taxEstimate,
        advertisingEstimate,
        advertisingPercent: advertising.percent,
        orderBoostPercent: advertising.orderBoost,
        topPromotionPercent: advertising.top,
        // Основание процента ТОП: расход кампаний карточки и её выручка за 28 дней.
        topPromotionSpend: topBasis.spend,
        topPromotionRevenue: topBasis.revenue,
        topPromotionUnits: topBasis.units,
        // Продаж карточки мало — взята средняя доля по магазину, не её собственная.
        topPromotionLowSales: topBasis.lowSales,
        advertisingObservedAt: advertisingRate?.observedAt ?? null,
        advertisingSource: advertising.source,
        orderBoostEnabled,
        // Хранение, штрафы приёмки и прочие сборы Uzum: средний % выручки магазина за 28 дней, как строка «прочие сборы» в «Профите».
        marketplaceFeesPercent,
        marketplaceFeesEstimate,
        marketplaceCommissionEstimate,
        sellerPayout,
        sellerPayoutTotal: sellerPayout * Math.max(0, sku.stock),
        // Товар компании, от цены которого в $ считается себестоимость (null — сумма введена вручную).
        supplierItemCode: sku.supplierItemCode ?? null,
        sellerPayoutSource: payout.source,
        sellerPayoutSourcePrice: payout.sourcePrice,
        sellerPayoutSourceIssuedAt: payout.sourceIssuedAt,
        sellerPayoutCommissionPercent: payout.commissionPercent,
        sellerPayoutLogistics: payout.logistics,
        sellerPayoutFromSibling: payout.fromSibling,
        logisticsFromSupplies: Boolean(allocated?.units),
        fullCostEstimate,
        marginEstimate: fullCostEstimate === null ? null : sellerPayout - fullCostEstimate,
        marginEstimateKnown: fullCostEstimate !== null,
      };
    });
  }

  async getSettings() {
    const shop = await this.activeShop();
    const settings = await this.prisma.financialSettings.upsert({
      where: { shopId: shop.id },
      update: {},
      create: { shopId: shop.id, taxPercent: 1, advertisingPercent: 0, marketplaceCommissionFallbackPercent: 0, payoutDelayDays: 10, payoutSchedule: 'BIWEEKLY', payoutServiceFeePercent: 0, urgentWithdrawalFeePercent: 2.5 },
    });
    return {
      taxPercent: Number(settings.taxPercent),
      advertisingPercent: 0,
      advertisingMode: 'UZUM_PRODUCT_FACT',
      marketplaceCommissionFallbackPercent: Number(settings.marketplaceCommissionFallbackPercent),
      payoutDelayDays: Number(settings.payoutDelayDays),
      payoutSchedule: String((settings as any).payoutSchedule || 'BIWEEKLY'),
      payoutServiceFeePercent: Number((settings as any).payoutServiceFeePercent ?? 0),
      urgentWithdrawalFeePercent: Number((settings as any).urgentWithdrawalFeePercent ?? 2.5),
    };
  }

  async saveSettings(input: { taxPercent: number; marketplaceCommissionFallbackPercent: number; payoutDelayDays: number; payoutSchedule?: string; payoutServiceFeePercent?: number; urgentWithdrawalFeePercent?: number }) {
    const shop = await this.activeShop();
    const data = { ...input, advertisingPercent: 0 };
    const settings = await this.prisma.financialSettings.upsert({
      where: { shopId: shop.id },
      update: data,
      create: { shopId: shop.id, ...data },
    });
    return {
      taxPercent: Number(settings.taxPercent),
      advertisingPercent: 0,
      advertisingMode: 'UZUM_PRODUCT_FACT',
      marketplaceCommissionFallbackPercent: Number(settings.marketplaceCommissionFallbackPercent),
      payoutDelayDays: Number(settings.payoutDelayDays),
      payoutSchedule: String((settings as any).payoutSchedule || 'BIWEEKLY'),
      payoutServiceFeePercent: Number((settings as any).payoutServiceFeePercent ?? 0),
      urgentWithdrawalFeePercent: Number((settings as any).urgentWithdrawalFeePercent ?? 2.5),
    };
  }

  /** Курс последней оплаты компании и её товары с ценой в $ — к ним привязывается себестоимость SKU. */
  async binding() {
    const shop = await this.activeShop();
    const [entries, items] = await Promise.all([
      this.prisma.supplierEntry.findMany({ where: { shopId: shop.id, type: 'PAYMENT' }, select: { type: true, day: true, rate: true, createdAt: true } }),
      this.prisma.supplierItem.findMany({ where: { shopId: shop.id, priceUsd: { gt: 0 } }, select: { code: true, title: true, priceUsd: true }, orderBy: { code: 'asc' } }),
    ]);
    const rate = latestPaymentRate(entries);
    return { rate: rate?.rate ?? null, day: rate?.day ?? null, items: items.map((item) => ({ code: item.code, title: item.title, priceUsd: Number(item.priceUsd) })) };
  }

  /**
   * Что изменится у привязанных SKU при текущих ценах компании и курсе. `links` — привязки, которые ещё не записаны
   * (предпросмотр в scripts/bind-costs.ts).
   */
  async boundCostPlan(links?: Map<string, number | null>) {
    const shop = await this.activeShop();
    const binding = await this.binding();
    const skus = await this.prisma.sku.findMany({
      where: { product: { shopId: shop.id }, ...(links?.size ? { OR: [{ supplierItemCode: { not: null } }, { id: { in: [...links.keys()] } }] } : { supplierItemCode: { not: null } }) },
      select: { id: true, sellerSku: true, supplierItemCode: true, costs: { where: { validTo: null }, orderBy: { validFrom: 'desc' }, take: 1 } },
    });
    type OpenCost = { amount: unknown; packagingCost: unknown; warehouseLogisticsCost: unknown; additionalCost: unknown } | null;
    const open = new Map<string, OpenCost>(skus.map((sku): [string, OpenCost] => [sku.id, sku.costs[0] ?? null]));
    const names = new Map<string, string | null>(skus.map((sku): [string, string | null] => [sku.id, sku.sellerSku]));
    const changes = boundCostChanges(
      skus.map((sku) => ({ skuId: sku.id, supplierItemCode: links?.has(sku.id) ? links.get(sku.id) : sku.supplierItemCode, amount: open.get(sku.id) ? Number(open.get(sku.id)!.amount) : null })),
      new Map(binding.items.map((item) => [item.code, item.priceUsd])),
      binding.rate,
    ).map((change) => ({ ...change, sellerSku: names.get(change.skuId) ?? null }));
    return { rate: binding.rate, day: binding.day, bound: skus.length, changes, open };
  }

  /**
   * Переписывает себестоимость привязанных SKU: цена компании в $ × курс последней оплаты. Вызывается после каждой
   * правки «Долга поставщику» (оплата с новым курсом, новая цена товара) и после смены привязки. Упаковка и доп.
   * расходы SKU переносятся как есть.
   */
  async applyBoundCosts() {
    const plan = await this.boundCostPlan();
    if (plan.changes.length) {
      const now = new Date();
      await this.prisma.$transaction(async (tx) => {
        for (const change of plan.changes) {
          const previous = plan.open.get(change.skuId);
          await tx.skuCost.updateMany({ where: { skuId: change.skuId, validTo: null }, data: { validTo: now } });
          await tx.skuCost.create({
            data: {
              skuId: change.skuId,
              amount: change.to,
              packagingCost: Number(previous?.packagingCost ?? 0),
              warehouseLogisticsCost: Number(previous?.warehouseLogisticsCost ?? 0),
              additionalCost: Number(previous?.additionalCost ?? 0),
              validFrom: now,
              createdBy: 'usd-rate',
            },
          });
        }
      }, { timeout: 60_000 });
      this.logger.log(`Себестоимость по курсу ${plan.rate} (оплата ${plan.day}): переписано ${plan.changes.length} SKU из ${plan.bound} привязанных`);
    }
    return { rate: plan.rate, day: plan.day, bound: plan.bound, changes: plan.changes };
  }

  async saveBulk(items: { skuId: string; amount: number; packagingCost?: number; warehouseLogisticsCost?: number; additionalCost?: number; supplierItemCode?: number | null }[]) {
    const now = new Date();
    // Привязка к товару компании: сумма берётся из его цены в $ и курса, присланная вручную не используется.
    const binding = await this.binding();
    const priceUsd = new Map(binding.items.map((item) => [item.code, item.priceUsd]));
    for (const item of items) {
      if (item.supplierItemCode !== undefined && item.supplierItemCode !== null && !priceUsd.has(item.supplierItemCode)) throw new BadRequestException(`Товара компании с кодом ${item.supplierItemCode} и ценой в $ нет в «Долге поставщику»`);
    }
    const current = await this.prisma.sku.findMany({ where: { id: { in: items.map((item) => item.skuId) } }, select: { id: true, supplierItemCode: true } });
    const currentCode = new Map(current.map((sku) => [sku.id, sku.supplierItemCode ?? null]));
    await this.prisma.$transaction(async (tx) => {
      for (const item of items) {
        const code = item.supplierItemCode !== undefined ? item.supplierItemCode : currentCode.get(item.skuId) ?? null;
        if (item.supplierItemCode !== undefined) await tx.sku.update({ where: { id: item.skuId }, data: { supplierItemCode: item.supplierItemCode } });
        const bound = code === null ? null : boundCostAmount(priceUsd.get(code), binding.rate);
        await tx.skuCost.updateMany({ where: { skuId: item.skuId, validTo: null }, data: { validTo: now } });
        await tx.skuCost.create({
          data: {
            skuId: item.skuId,
            amount: bound ?? item.amount,
            packagingCost: item.packagingCost || 0,
            warehouseLogisticsCost: item.warehouseLogisticsCost || 0,
            additionalCost: item.additionalCost || 0,
            validFrom: now,
          },
        });
      }
    });
    return { saved: items.length };
  }
}
