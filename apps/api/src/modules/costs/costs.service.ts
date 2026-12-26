import { BadRequestException, Injectable } from '@nestjs/common';
import { boostKnownOff, latestAdvertisingRates, skuAdvertisingPercent, TOP_PROMOTION_CODE, topPromotionPercent } from '../../common/advertising';
import { loadBoostState } from '../../common/boost-state';
import { tashkentKey } from '../../common/period';
import { PrismaService } from '../../common/prisma.service';
import { isArchivedSku } from '../../common/sku-archive';
import { selectCurrentSkuPayout, SkuPayoutObservation } from '../../common/sku-payout';
import { cardName, skuTraits } from '../../common/stock-where';
import { uzumPhoto } from '../../common/uzum-photo';

@Injectable()
export class CostsService {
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
    // «Буст в ТОП» — средний % выручки магазина за 28 полных дней до вчерашнего (вчерашний расход
    // Uzum публикует только наутро), так же его делит «Профит».
    const dayStart = (offset: number) => new Date(`${tashkentKey(new Date(Date.now() + offset * 86_400_000))}T00:00:00+05:00`);
    const topFrom = dayStart(-29);
    const topTo = dayStart(-1);
    const [topSpend, topRevenue] = await Promise.all([
      this.prisma.marketplaceExpense.aggregate({
        where: { shopId: shop.id, code: { in: [TOP_PROMOTION_CODE, `return-${TOP_PROMOTION_CODE}`] }, serviceAt: { gte: topFrom, lt: topTo } },
        _sum: { amount: true },
      }),
      this.prisma.order.aggregate({
        where: { shopId: shop.id, issuedAt: { gte: topFrom, lt: topTo }, state: { not: 'CANCELED' }, payout: { gt: 0 } },
        _sum: { grossRevenue: true },
      }),
    ]);
    const topPercent = topPromotionPercent(Number(topSpend._sum.amount ?? 0), Number(topRevenue._sum.grossRevenue ?? 0));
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
    const orderItems = await this.prisma.orderItem.findMany({
      where: { skuId: { in: rows.map((sku) => sku.id) }, order: { payoutReported: true, state: { not: 'CANCELED' } } },
      include: { order: true },
      orderBy: { order: { dateIssued: 'desc' } },
      take: 5000,
    });
    const payoutBySku = new Map<string, SkuPayoutObservation[]>();
    for (const item of orderItems) {
      if (!item.skuId || !item.quantity) continue;
      const orderGross = Number(item.order.grossRevenue);
      const orderPayout = Number(item.order.payout);
      const itemGross = Number(item.amount);
      if (orderGross <= 0 || orderPayout <= 0 || orderPayout > orderGross || itemGross <= 0) continue;
      const current = payoutBySku.get(item.skuId) || [];
      current.push({ issuedAt: item.order.dateIssued, itemGross, orderGross, orderPayout, quantity: item.quantity });
      payoutBySku.set(item.skuId, current);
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
      const advertising = skuAdvertisingPercent(advertisingRate?.percent, boostKnownOff(sku.product.externalId, boostState), topPercent);
      // Имя поля прежнее, для экрана: «процент рекламы известен».
      const orderBoostEnabled = advertising.percent !== null;
      const advertisingEstimate = advertising.percent === null ? null : price * advertising.percent / 100;
      const marketplaceCommissionEstimate = 0;
      const payout = selectCurrentSkuPayout(price, payoutBySku.get(sku.id) || [], marketplaceCommissionFallbackPercent);
      const sellerPayout = payout.amount;
      const fullCostEstimate = advertisingEstimate === null
        ? null
        : cost + packagingCost + warehouseLogisticsCost + additionalCost + taxEstimate + advertisingEstimate;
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
        advertisingObservedAt: advertisingRate?.observedAt ?? null,
        advertisingSource: advertising.source,
        orderBoostEnabled,
        marketplaceCommissionEstimate,
        sellerPayout,
        sellerPayoutTotal: sellerPayout * Math.max(0, sku.stock),
        sellerPayoutSource: payout.source,
        sellerPayoutSourcePrice: payout.sourcePrice,
        sellerPayoutSourceIssuedAt: payout.sourceIssuedAt,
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

  async saveBulk(items: { skuId: string; amount: number; packagingCost?: number; warehouseLogisticsCost?: number; additionalCost?: number }[]) {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      for (const item of items) {
        await tx.skuCost.updateMany({ where: { skuId: item.skuId, validTo: null }, data: { validTo: now } });
        await tx.skuCost.create({
          data: {
            skuId: item.skuId,
            amount: item.amount,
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
