export type AdvertisingExpenseLike = {
  id?: string | null;
  productExternalId?: string | null;
  serviceAt?: Date | string | null;
  createdAt?: Date | string | null;
  name?: string | null;
  raw?: unknown;
};

export type ProductAdvertisingRate = {
  productExternalId: string;
  percent: number;
  observedAt: Date;
  createdAt?: Date;
  id?: string;
};

export type ProductAdvertisingRateTimeline = Map<string, ProductAdvertisingRate[]>;

/**
 * Статус «Буста заказов» товара из кабинета. Ставка из журнала У000120 живёт 30 дней, и без статуса
 * выключенный буст ещё месяц «съедал» прибыль в оценках и в Telegram (владелец 09.11.2026: «я их
 * отключил — если есть списание, показывать, если нет — не считать»). На паузе последняя ставка
 * покрывает только заказы до конца дня её последнего показа: позже буст их уже не продвигал.
 */
export type BoostStateMap = Map<string, { active: boolean }>;

/** Свежесть статуса из кабинета: старше — считаем неизвестным и оцениваем по-старому. */
export const BOOST_STATE_MAX_AGE_MS = 6 * 3_600_000;

export function boostStateMap(
  products: Array<{ externalId: string; orderBoostStatus?: string | null; orderBoostCheckedAt?: Date | null }>,
  now: Date = new Date(),
): BoostStateMap {
  const map: BoostStateMap = new Map();
  for (const product of products) {
    const status = String(product.orderBoostStatus ?? '').trim().toUpperCase();
    const checkedAt = product.orderBoostCheckedAt ? new Date(product.orderBoostCheckedAt) : null;
    if (!status || !checkedAt || now.getTime() - checkedAt.getTime() > BOOST_STATE_MAX_AGE_MS) continue;
    map.set(String(product.externalId), { active: status === 'ACTIVE' });
  }
  return map;
}

/** Товар на паузе и заказ сделан после дня последнего показа — буст его не продвигал, оценки нет. */
export function boostPausedFor(rate: Pick<ProductAdvertisingRate, 'productExternalId' | 'observedAt'>, at: Date, boostState?: BoostStateMap): boolean {
  const state = boostState?.get(rate.productExternalId);
  if (!state || state.active) return false;
  return at.getTime() >= rate.observedAt.getTime() + 86_400_000;
}

/** Буст товара точно выключен (статус кабинета свежий и не ACTIVE). */
export function boostKnownOff(productExternalId: string | null | undefined, boostState?: BoostStateMap): boolean {
  const state = boostState?.get(String(productExternalId ?? '').trim());
  return Boolean(state && !state.active);
}

export const ORDER_BOOST_CODE = 'У000120';
export const TOP_PROMOTION_CODE = 'У000119';
export const ADVERTISING_EXPENSE_CODES = [
  ORDER_BOOST_CODE,
  TOP_PROMOTION_CODE,
  `return-${ORDER_BOOST_CODE}`,
  `return-${TOP_PROMOTION_CODE}`,
] as const;

export function baseAdvertisingCode(code: unknown): string {
  return String(code ?? '').replace(/^return-/u, '');
}

function finitePercent(value: unknown): number | null {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'string') {
    value = value.replace(',', '.').trim();
    if (!value) return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : null;
}

function objectPercent(raw: unknown): number | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  for (const key of [
    'promotionPercent',
    'advertisingPercent',
    'salePercent',
    'boostPercent',
    'percent',
  ]) {
    const value = finitePercent(source[key]);
    if (value !== null) return value;
  }
  return null;
}

/**
 * Uzum currently embeds the Boost-orders rate in the expense description.
 * Both Russian and Uzbek descriptions exist in exports/API responses, for
 * example "Процент за продажу — 5%" and "Sotuvdan foiz — 6%".
 */
export function parseAdvertisingPercent(name: unknown, raw?: unknown): number | null {
  const explicit = objectPercent(raw);
  if (explicit !== null) return explicit;

  const text = String(name ?? '').normalize('NFKC');
  const labelled = text.match(
    /(?:процент\s+за\s+продажу|sotuv(?:dan)?\s+foiz(?:i)?|сотув(?:дан)?\s+фоиз(?:и)?)[^\d]{0,24}(\d+(?:[.,]\d+)?)\s*%/iu,
  )?.[1];
  if (labelled !== undefined) return finitePercent(labelled);

  // Expense У000120 contains a single percentage. Keep this fallback here so
  // harmless wording changes by Uzum do not silently turn a known rate into 0.
  const onlyPercent = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*%/gu)];
  return onlyPercent.length === 1 ? finitePercent(onlyPercent[0][1]) : null;
}

function validDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const isoDate = trimmed.match(/^(\d{4})[-./](\d{2})[-./](\d{2})$/u);
    if (isoDate) return new Date(`${isoDate[1]}-${isoDate[2]}-${isoDate[3]}T00:00:00+05:00`);
    const localDate = trimmed.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/u);
    if (localDate) return new Date(`${localDate[3]}-${localDate[2]}-${localDate[1]}T00:00:00+05:00`);
  }
  const numeric = Number(value);
  const parsed = value instanceof Date
    ? value
    : Number.isFinite(numeric) && numeric > 0
      ? new Date(numeric > 10_000_000_000 ? numeric : numeric * 1000)
      : new Date(String(value));
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function rawAdvertisingEffectiveAt(raw: unknown): Date | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  for (const key of [
    'promotionDate',
    'displayDate',
    'showDate',
    'shownAt',
    'advertisingDate',
    'orderDate',
    'dateDisplay',
    'dateShown',
  ]) {
    const parsed = validDate(source[key]);
    if (parsed) return parsed;
  }
  return null;
}

/** Date when the advertised order was shown, not the later ledger debit date. */
export function parseAdvertisingEffectiveAt(name: unknown, raw?: unknown): Date | null {
  const explicit = rawAdvertisingEffectiveAt(raw);
  if (explicit) return explicit;
  const text = String(name ?? '').normalize('NFKC');
  const token = text.match(
    /(?:namoyish|намойиш|показ(?:\s+рекламы)?|дата\s+показа)[^\d]{0,32}(\d{4}[-./]\d{2}[-./]\d{2}|\d{2}[./-]\d{2}[./-]\d{4})/iu,
  )?.[1];
  return token ? validDate(token) : null;
}

function rateFromExpense(expense: AdvertisingExpenseLike): ProductAdvertisingRate | null {
  const productExternalId = String(expense.productExternalId ?? '').trim();
  // serviceAt is the day Uzum debited the seller after fulfilment. The rate
  // belongs to the original display/order day embedded as "Namoyish"/"Показ".
  const observedAt = parseAdvertisingEffectiveAt(expense.name, expense.raw)
    ?? validDate(expense.serviceAt);
  const percent = parseAdvertisingPercent(expense.name, expense.raw);
  if (!productExternalId || !observedAt || percent === null) return null;

  const createdAt = validDate(expense.createdAt);
  const id = String(expense.id ?? '').trim();
  return {
    productExternalId,
    percent,
    observedAt,
    ...(createdAt ? { createdAt } : {}),
    ...(id ? { id } : {}),
  };
}

function compareAdvertisingRates(a: ProductAdvertisingRate, b: ProductAdvertisingRate): number {
  const observedAt = a.observedAt.getTime() - b.observedAt.getTime();
  if (observedAt !== 0) return observedAt;

  const aCreatedAt = a.createdAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  const bCreatedAt = b.createdAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  if (aCreatedAt !== bCreatedAt) return aCreatedAt < bCreatedAt ? -1 : 1;

  const aId = a.id ?? '';
  const bId = b.id ?? '';
  if (aId !== bId) return aId < bId ? -1 : 1;

  // Legacy callers may not provide createdAt/id. Percent is a stable final
  // tie-breaker so the result still does not depend on database row order.
  return a.percent - b.percent;
}

export function latestAdvertisingRates(
  expenses: AdvertisingExpenseLike[],
  options: { now?: Date; lookbackDays?: number; boostState?: BoostStateMap } = {},
): Map<string, ProductAdvertisingRate> {
  const now = options.now ?? new Date();
  const lookbackDays = Math.max(0, Number(options.lookbackDays ?? 30));
  const cutoff = new Date(now.getTime() - lookbackDays * 86_400_000);
  const rates = new Map<string, ProductAdvertisingRate>();

  for (const expense of expenses) {
    const candidate = rateFromExpense(expense);
    if (!candidate || candidate.observedAt < cutoff || candidate.observedAt > now) continue;
    const current = rates.get(candidate.productExternalId);
    if (!current || compareAdvertisingRates(candidate, current) > 0) {
      rates.set(candidate.productExternalId, candidate);
    }
  }
  for (const [productExternalId, rate] of rates) if (boostPausedFor(rate, now, options.boostState)) rates.delete(productExternalId);
  return rates;
}

export function advertisingRateTimeline(expenses: AdvertisingExpenseLike[]): ProductAdvertisingRateTimeline {
  const timeline: ProductAdvertisingRateTimeline = new Map();
  for (const expense of expenses) {
    const candidate = rateFromExpense(expense);
    if (!candidate) continue;
    const rows = timeline.get(candidate.productExternalId) ?? [];
    rows.push(candidate);
    timeline.set(candidate.productExternalId, rows);
  }
  for (const rows of timeline.values()) rows.sort(compareAdvertisingRates);
  return timeline;
}

export function advertisingRateAt(
  timeline: ProductAdvertisingRateTimeline,
  productExternalId: string | null | undefined,
  at: Date,
  options: { maxAgeDays?: number; boostState?: BoostStateMap } = {},
): ProductAdvertisingRate | null {
  const rows = timeline.get(String(productExternalId ?? '').trim()) ?? [];
  let result: ProductAdvertisingRate | null = null;
  for (const row of rows) {
    if (row.observedAt > at) break;
    result = row;
  }
  if (!result) return null;
  const maxAgeDays = Math.max(0, Number(options.maxAgeDays ?? 30));
  if (boostPausedFor(result, at, options.boostState)) return null;
  return at.getTime() - result.observedAt.getTime() <= maxAgeDays * 86_400_000 ? result : null;
}

export function advertisingEstimate(
  items: Array<{ amount: unknown; productExternalId?: string | null }>,
  rates: Map<string, ProductAdvertisingRate>,
): { amount: number; effectivePercent: number; coveredRevenue: number; totalRevenue: number } {
  let amount = 0;
  let coveredRevenue = 0;
  let totalRevenue = 0;
  for (const item of items) {
    const revenue = Math.max(0, Number(item.amount) || 0);
    totalRevenue += revenue;
    const rate = rates.get(String(item.productExternalId ?? '').trim());
    if (!rate) continue;
    coveredRevenue += revenue;
    amount += revenue * rate.percent / 100;
  }
  return {
    amount,
    effectivePercent: totalRevenue > 0 ? amount / totalRevenue * 100 : 0,
    coveredRevenue,
    totalRevenue,
  };
}

export function advertisingEstimateAt(
  items: Array<{ amount: unknown; productExternalId?: string | null }>,
  timeline: ProductAdvertisingRateTimeline,
  at: Date,
  options: { maxRateAgeDays?: number; boostState?: BoostStateMap } = {},
): { amount: number; effectivePercent: number; coveredRevenue: number; totalRevenue: number } {
  let amount = 0;
  let coveredRevenue = 0;
  let totalRevenue = 0;
  for (const item of items) {
    const revenue = Math.max(0, Number(item.amount) || 0);
    totalRevenue += revenue;
    // Буст выключен — реклама по заказу известна и равна нулю: выручка покрыта, суммы нет.
    if (boostKnownOff(item.productExternalId, options.boostState)) {
      // Заказ до паузы буст ещё продвигал — его списание придёт по последней ставке.
      const last = advertisingRateAt(timeline, item.productExternalId, at, { maxAgeDays: options.maxRateAgeDays, boostState: options.boostState });
      coveredRevenue += revenue;
      if (last) amount += revenue * last.percent / 100;
      continue;
    }
    const rate = advertisingRateAt(timeline, item.productExternalId, at, { maxAgeDays: options.maxRateAgeDays });
    if (!rate) continue;
    coveredRevenue += revenue;
    amount += revenue * rate.percent / 100;
  }
  return {
    amount,
    effectivePercent: totalRevenue > 0 ? amount / totalRevenue * 100 : 0,
    coveredRevenue,
    totalRevenue,
  };
}

/**
 * «Буст в ТОП» в процентах выручки магазина: расход У000119 (за вычетом возвратов) / выручка выкупов
 * за то же окно. Экран «Профит» делит ТОП между заказами так же — по доле выручки, — поэтому
 * оценка в себестоимости SKU берёт этот же процент. null — выручки нет, а расход был (процент не знаем).
 */
export function topPromotionPercent(spend: number, revenue: number): number | null {
  const s = Number.isFinite(spend) ? spend : 0;
  const r = Number.isFinite(revenue) ? revenue : 0;
  if (r > 0) return Math.max(0, s) / r * 100;
  return s > 0 ? null : 0;
}

export type TopPromotionShares = {
  /** Процент «Буста в ТОП» от выручки карточки; null — расход был, а выкупов не было. */
  percentFor: (productExternalId: string | null | undefined) => number | null;
  /** Из чего получен процент карточки: расход её кампаний и её выручка за окно — чтобы на экране было видно, что продаж мало. */
  basisFor: (productExternalId: string | null | undefined) => { spend: number; revenue: number; units: number | null; lowSales: boolean };
  /** Расход кампаний, которые не привязаны к карточке: делится на всех процентом выручки магазина. */
  sharedPercent: number | null;
  unknownCampaigns: string[];
};

/** Меньше стольких выкупов карточки за окно — её собственную долю «Буста в ТОП» на остаток не переносим. */
export const TOP_PROMOTION_MIN_UNITS = 10;

/**
 * «Буст в ТОП» по карточкам (экран «Себестоимость»): расход кампании относится к карточке, которую она рекламирует,
 * и делится на выручку этой же карточки за то же окно. До 26.12.2026 весь расход магазина делился на всю выручку,
 * и у каждой карточки стоял один процент, хотя кампании тратят по-разному: у новинок доля рекламы в разы выше, чем
 * у старых карточек, и их прибыль на штуку выглядела лучше настоящей. Кампания, которой нет в списке привязок,
 * по-прежнему делится на всех (sharedPercent) и называется в unknownCampaigns. Карточка с рекламой, но с выкупами
 * меньше порога (запуск) получает среднюю долю магазина и флаг lowSales: расход на пару продаж — шум, а не ставка.
 */
export function topPromotionByProduct(
  spendByCampaign: Array<{ campaignExternalId: string | null | undefined; amount: number }>,
  campaignProduct: Record<string, string>,
  revenueByProduct: Map<string, number>,
  options: { unitsByProduct?: Map<string, number>; minUnits?: number } = {},
): TopPromotionShares {
  const spend = new Map<string, number>();
  const unknown = new Set<string>();
  let shared = 0;
  for (const row of spendByCampaign) {
    const amount = Number.isFinite(row.amount) ? row.amount : 0;
    const campaign = String(row.campaignExternalId ?? '').trim();
    const product = campaignProduct[campaign];
    if (!product) { shared += amount; if (campaign && amount > 0) unknown.add(campaign); continue; }
    spend.set(product, (spend.get(product) ?? 0) + amount);
  }
  const totalRevenue = [...revenueByProduct.values()].reduce((sum, value) => sum + (Number.isFinite(value) ? Math.max(0, value) : 0), 0);
  const sharedPercent = topPromotionPercent(shared, totalRevenue);
  // Карточка на запуске: реклама уже идёт, а выкупов единицы. Её собственная доля — шум (расход на две продажи),
  // и на весь остаток её не переносим: берём среднюю по магазину и говорим об этом (lowSales).
  const shopPercent = topPromotionPercent([...spend.values()].reduce((sum, value) => sum + value, shared), totalRevenue);
  const minUnits = options.minUnits ?? TOP_PROMOTION_MIN_UNITS;
  const unitsOf = (id: string) => (options.unitsByProduct ? options.unitsByProduct.get(id) ?? 0 : null);
  const lowSales = (id: string) => { const units = unitsOf(id); return units !== null && units < minUnits && (spend.get(id) ?? 0) > 0; };
  return {
    sharedPercent,
    unknownCampaigns: [...unknown].sort(),
    basisFor: (productExternalId) => { const id = String(productExternalId ?? '').trim(); return { spend: spend.get(id) ?? 0, revenue: revenueByProduct.get(id) ?? 0, units: unitsOf(id), lowSales: lowSales(id) }; },
    percentFor: (productExternalId) => {
      const id = String(productExternalId ?? '').trim();
      if (lowSales(id)) return shopPercent;
      const own = topPromotionPercent(spend.get(id) ?? 0, revenueByProduct.get(id) ?? 0);
      return own === null || sharedPercent === null ? null : own + sharedPercent;
    },
  };
}

/**
 * Прочие сборы Uzum из журнала расходов — хранение, штрафы приёмки, обработка, закрепление отзыва: всё, что не реклама,
 * не логистика заказа (она уже в выплате) и не сбор за поставку У000101 (он уходит в «доставку поставки»).
 * Те же правила, по которым «Профит» собирает строку «прочие сборы» (DashboardService.overview).
 */
export function isOtherMarketplaceFee(code: unknown): boolean {
  const base = baseAdvertisingCode(code);
  if (base === ORDER_BOOST_CODE || base === TOP_PROMOTION_CODE) return false;
  return !/^logistics-/.test(base) && base !== 'У000101' && base !== 'BALANCE_CORRECTION';
}

export type SkuAdvertisingPercent = {
  /** Итоговый процент рекламы от цены; null — неизвестен, прибыль SKU не считается. */
  percent: number | null;
  /** «Буст заказов»: последняя ставка товара, 0 при выключенном бусте, null — неизвестно. */
  orderBoost: number | null;
  top: number | null;
  source: 'UZUM_EXPENSE' | 'BOOST_OFF' | 'NOT_OBSERVED';
};

/**
 * Реклама в оценке себестоимости SKU (экран «Себестоимость»). «Буст заказов» — последняя
 * наблюдённая ставка товара; если ставки нет, а статус кабинета свежий и не ACTIVE (владелец
 * 09.11.2026: «я их отключил — если есть списание, показывать, если нет — не считать»), это
 * известный 0, а не «нет ставки». Без ставки и без статуса процент неизвестен, 0 не подставляется.
 * Плюс «Буст в ТОП» процентом выручки карточки (`topPromotionByProduct`). До 08.12.2026 экран
 * брал только «Буст заказов» и при выключенном бусте не считал прибыль ни у одного SKU (224 из 224).
 */
export function skuAdvertisingPercent(orderBoostRate: number | null | undefined, boostOff: boolean, topPercent: number | null): SkuAdvertisingPercent {
  const rate = orderBoostRate === null || orderBoostRate === undefined || !Number.isFinite(orderBoostRate) ? null : Math.max(0, orderBoostRate);
  const orderBoost = rate !== null ? rate : boostOff ? 0 : null;
  const source = rate !== null ? 'UZUM_EXPENSE' : boostOff ? 'BOOST_OFF' : 'NOT_OBSERVED';
  const percent = orderBoost === null || topPercent === null ? null : orderBoost + topPercent;
  return { percent, orderBoost, top: topPercent, source };
}
