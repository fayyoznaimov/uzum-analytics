import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { IntegrationType, Prisma } from '@prisma/client';
import { DEFAULT_MAX_STEP_PERCENT, keptFullPrice, planPriceChange } from '../../common/pricing';
import { PrismaService } from '../../common/prisma.service';
import { uzumErrorDetail, uzumRequest } from '../../common/uzum-http';
import { IntegrationsService } from '../integrations/integrations.service';

export type SendPriceOptions = {
  /** По умолчанию true: только лог, в Uzum ничего не уходит. */
  dryRun?: boolean;
  minPrice?: number;
  maxStepPercent?: number;
  fullPrice?: number;
  /** Передать skuTitle из Uzum вместе с ценой. */
  withSkuTitle?: boolean;
  allowDuringPromo?: boolean;
  source?: string;
  reason?: string;
  /** Правило автоцен — пишется в PriceChange.rule. */
  rule?: string;
  /** Данные решения автоцен — пишутся в PriceChange.context. */
  context?: Record<string, unknown>;
};

export type LiveSku = {
  productExternalId: string;
  skuExternalId: string;
  title: string;
  skuTitle: string | null;
  price: number | null;
  /** Зачёркнутая цена («цена до скидки»), если Uzum её отдаёт. */
  fullPrice: number | null;
  blocked: boolean;
  archived: boolean;
  inPromo: boolean;
  promoName: string | null;
};

@Injectable()
export class PricingService {
  private readonly logger = new Logger(PricingService.name);
  private readonly base = 'https://api-seller.uzum.uz/api/seller-openapi';
  constructor(private readonly prisma: PrismaService, private readonly integrations: IntegrationsService) {}

  private request(method: 'GET' | 'POST', path: string, token: string, params?: Record<string, string | number>, body?: unknown): Promise<any> {
    return uzumRequest(path, {
      method, token, params, body, timeoutMs: 30_000,
      // Повторяем только 429: запрос не дошёл до обработки. На 5xx после POST
      // цена могла уже примениться — повтор решает человек, а не цикл.
      retry: {
        attempts: 3,
        shouldRetry: (status) => status === 429,
        backoffMs: (_status, attempt) => 5_000 * (attempt + 1),
        warn: (message) => this.logger.warn(message),
      },
      buildError: (status, parsed, rawText, requestPath) => {
        const detail = uzumErrorDetail(parsed);
        const readOnly = status === 403 && /read.?only/i.test(String(detail || rawText));
        // sku-price-001 «Ску нельзя редактировать»: SKU в акции платформы «Скидка Uzum» (скидку компенсирует
        // Uzum Market, в кабинете — метка рядом с ценой). Такой акции нет в marketing/sales, цену нельзя
        // менять ни через OpenAPI, ни через акционный API, пока она идёт (установлено 06.10.2026: заблокирован
        // был весь магазин; то же самое 25.09.2026).
        const locked = parsed?.errors?.some((row: any) => row?.code === 'sku-price-001');
        const hint = readOnly
          ? ' (токен Uzum выдан только на чтение — для изменения цен нужен токен с правом записи)'
          : locked ? ' (Uzum запретил менять цену этого SKU — sku-price-001)' : '';
        const error: any = new Error(`${requestPath}: HTTP ${status}${detail ? ` — ${detail}` : ''}${hint}`);
        error.responseBody = parsed;
        return error;
      },
    });
  }

  private int(value: any): number | null {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
  }

  /** Все SKU магазина из Uzum постранично; onSku возвращает true, чтобы остановиться. */
  private async scanLiveSkus(externalShopId: string, token: string, onSku: (sku: LiveSku) => boolean | void): Promise<void> {
    const pageLimit = Math.max(1, Number(process.env.PRODUCT_SYNC_MAX_PAGES || 100));
    for (let page = 0; page < pageLimit; page++) {
      const data = await this.request('GET', `/v1/product/shop/${externalShopId}`, token, { page, size: 100 });
      const products = ['productList', 'content', 'payload', 'data', 'products', 'items'].map((key) => data?.[key]).find(Array.isArray);
      if (!products) throw new Error(`/v1/product/shop/${externalShopId} returned an unrecognized payload`);
      for (const item of products) {
        const skus = ['skus', 'skuList', 'variants', 'items'].map((key) => item?.[key]).find(Array.isArray) || [];
        for (const sku of skus) {
          const skuExternalId = String(sku?.skuId ?? sku?.id ?? '');
          if (!skuExternalId) continue;
          const stop = onSku({
            productExternalId: String(item.productId ?? item.id ?? item.cardId ?? ''),
            skuExternalId,
            title: String(sku.skuFullTitle ?? sku.productTitle ?? item.title ?? ''),
            skuTitle: sku.skuTitle ? String(sku.skuTitle) : null,
            price: this.int(sku.price ?? sku.sellPrice),
            fullPrice: this.int(sku.fullPrice ?? sku.oldPrice),
            blocked: Boolean(sku.blocked),
            archived: Boolean(sku.archived),
            inPromo: Boolean(sku.specialOffer?.inOffer),
            promoName: sku.specialOffer?.promoName ?? null,
          });
          if (stop) return;
        }
      }
      if (products.length < 100) break;
    }
  }

  /** Свежая цена SKU прямо из Uzum: сохранённая в БД может отставать на интервал синхронизации. */
  private async readLiveSku(externalShopId: string, skuExternalId: string, token: string): Promise<LiveSku | null> {
    let found: LiveSku | null = null;
    await this.scanLiveSkus(externalShopId, token, (sku) => {
      if (sku.skuExternalId !== skuExternalId) return false;
      found = sku;
      return true;
    });
    return found;
  }

  /** Текущие цены и статусы всех SKU магазина из Uzum OpenAPI (для автоцен). */
  async liveSkus(externalShopId: string): Promise<Map<string, LiveSku>> {
    const cfg = await this.integrations.getPlain(IntegrationType.UZUM);
    if (!cfg?.token) throw new BadRequestException('Uzum API token не настроен');
    const result = new Map<string, LiveSku>();
    await this.scanLiveSkus(externalShopId, cfg.token, (sku) => { result.set(sku.skuExternalId, sku); });
    return result;
  }

  /** Полная себестоимость единицы из актуальной записи SkuCost (null, если не заведена). */
  async unitCost(skuExternalId: string, shopId: string) {
    const sku = await this.prisma.sku.findFirst({
      where: { externalId: skuExternalId, product: { shopId } },
      include: { costs: { where: { validTo: null }, orderBy: { validFrom: 'desc' }, take: 1 } },
    });
    const row = sku?.costs[0];
    if (!row) return { sku, unitCost: null };
    const total = Number(row.amount) + Number(row.packagingCost) + Number(row.additionalCost) + Number(row.warehouseLogisticsCost);
    return { sku, unitCost: total > 0 ? total : null };
  }

  /** Порог и шаг: явные параметры поверх PRICE_MIN_UZS / PRICE_MAX_STEP_PERCENT из окружения. */
  guardSettings(options: { minPrice?: number; maxStepPercent?: number }) {
    const envMin = Number(process.env.PRICE_MIN_UZS || 0);
    const minPrice = Math.max(options.minPrice ?? 0, Number.isFinite(envMin) ? envMin : 0) || null;
    const envStep = Number(process.env.PRICE_MAX_STEP_PERCENT);
    const maxStepPercent = options.maxStepPercent ?? (Number.isFinite(envStep) && envStep > 0 ? envStep : DEFAULT_MAX_STEP_PERCENT);
    return { minPrice, maxStepPercent };
  }

  /**
   * Изменение цены продажи одного SKU. Себестоимость этот метод Uzum не принимает.
   * Без dryRun: false ничего не отправляет. Каждая попытка пишется в PriceChange.
   */
  async sendPrice(skuId: string, newPrice: number, options: SendPriceOptions = {}) {
    const dryRun = options.dryRun !== false;
    const skuExternalId = String(skuId).trim();
    const cfg = await this.integrations.getPlain(IntegrationType.UZUM);
    if (!cfg?.token) throw new BadRequestException('Uzum API token не настроен');
    const shop = await this.prisma.shop.findFirst({ where: { isActive: true } });
    if (!shop) throw new BadRequestException('Нет активного магазина — сначала запустите синхронизацию');

    const live = await this.readLiveSku(shop.externalId, skuExternalId, cfg.token);
    if (!live) throw new BadRequestException(`SKU ${skuExternalId} не найден в магазине ${shop.externalId}`);
    const { sku, unitCost } = await this.unitCost(skuExternalId, shop.id);
    const { minPrice, maxStepPercent } = this.guardSettings(options);
    // OpenAPI зачёркнутую не отдаёт — берём последнюю отправленную базовую цену из журнала:
    // отправка без fullPrice её стирает, поэтому запись без неё значит «зачёркнутой нет».
    const lastSent = live.fullPrice === null && options.fullPrice === undefined
      ? await this.prisma.priceChange.findFirst({ where: { skuExternalId, kind: 'BASE', dryRun: false, status: 'SENT' }, orderBy: { createdAt: 'desc' }, select: { fullPrice: true } })
      : null;
    const fullPrice = keptFullPrice(options.fullPrice, live.fullPrice ?? lastSent?.fullPrice ?? null, newPrice, live.price);

    const plan = planPriceChange({
      shopExternalId: shop.externalId,
      productExternalId: live.productExternalId,
      skuExternalId,
      currentPrice: live.price,
      newPrice,
      fullPrice,
      skuTitle: options.withSkuTitle ? live.skuTitle : null,
      minPrice,
      unitCost,
      maxStepPercent,
      blocked: live.blocked,
      archived: live.archived,
      inPromo: live.inPromo,
      promoName: live.promoName,
      allowDuringPromo: options.allowDuringPromo,
    });
    const requestLog = { method: 'POST', url: this.base + plan.path, body: plan.body };
    const summary = {
      dryRun,
      allowed: plan.allowed,
      sku: { skuId: skuExternalId, productId: live.productExternalId, title: live.title, inPromo: live.inPromo, promoName: live.promoName },
      currentPrice: live.price,
      newPrice,
      deltaPercent: plan.deltaPercent === null ? null : Number(plan.deltaPercent.toFixed(2)),
      guards: { minPrice, unitCost, floor: plan.floor, maxStepPercent },
      violations: plan.violations,
      request: requestLog,
    };
    const record = (status: string, extra: { response?: unknown; verifiedPrice?: number | null; error?: string } = {}) => this.prisma.priceChange.create({
      data: {
        shopExternalId: shop.externalId,
        productExternalId: live.productExternalId,
        skuExternalId,
        oldPrice: live.price,
        newPrice,
        fullPrice,
        dryRun,
        status,
        violations: plan.violations.length ? (plan.violations as Prisma.InputJsonValue) : undefined,
        request: requestLog as Prisma.InputJsonValue,
        response: extra.response === undefined ? undefined : (extra.response as Prisma.InputJsonValue),
        verifiedPrice: extra.verifiedPrice ?? null,
        source: options.source || 'manual',
        reason: options.reason || null,
        rule: options.rule || null,
        context: options.context ? (options.context as Prisma.InputJsonValue) : undefined,
        error: extra.error || null,
      },
    });

    const tag = `SKU ${skuExternalId}: ${live.price ?? '?'} → ${newPrice}`;
    if (!plan.allowed) {
      this.logger.warn(`${dryRun ? '[dry-run] ' : ''}${tag} — отказ: ${plan.violations.map((v) => v.code).join(', ')}`);
      await record('REFUSED');
      return { ...summary, sent: false };
    }
    if (dryRun) {
      this.logger.log(`[dry-run] ${tag} — отправил бы POST ${plan.path} ${JSON.stringify(plan.body)}`);
      await record('DRY_RUN');
      return { ...summary, sent: false };
    }

    this.logger.log(`${tag} — отправляю POST ${plan.path} ${JSON.stringify(plan.body)}`);
    let response: unknown;
    try {
      response = await this.request('POST', plan.path, cfg.token, undefined, plan.body);
    } catch (error: any) {
      const message = String(error?.message || error);
      this.logger.error(`${tag} — ошибка: ${message}`);
      await record('ERROR', { response: error?.responseBody, error: message });
      throw new BadRequestException(message);
    }
    // Uzum применяет цену не мгновенно — перечитываем после паузы и фиксируем, что увидели.
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    const after = await this.readLiveSku(shop.externalId, skuExternalId, cfg.token).catch(() => null);
    const verifiedPrice = after?.price ?? null;
    if (sku && verifiedPrice !== null) await this.prisma.sku.update({ where: { id: sku.id }, data: { price: verifiedPrice } });
    await record('SENT', { response, verifiedPrice });
    this.logger.log(`${tag} — отправлено, Uzum сейчас показывает ${verifiedPrice ?? 'нет данных'}`);
    return { ...summary, sent: true, response, verifiedPrice };
  }

  async changes(skuId?: string, limit = 50, kind?: string) {
    return this.prisma.priceChange.findMany({
      where: { ...(skuId ? { skuExternalId: skuId } : {}), ...(kind ? { kind } : {}) },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(1, limit), 200),
    });
  }
}
