/**
 * Себестоимость от цены компании в долларах (владелец 26.12.2026: «у меня цена стоит в долларах, нужно в сом
 * переводить»). SKU привязывается к товару компании из «Долга поставщику» (`Sku.supplierItemCode` → `SupplierItem.code`),
 * и его себестоимость в сумах = цена товара в $ × курс последней оплаты компании. До этого на экране стояли суммы,
 * введённые вручную: к курсу они не были привязаны и после каждой оплаты по новому курсу расходились с ценой компании.
 *
 * Пересчитанная сумма записывается в `SkuCost.amount` новой строкой — все расчёты прибыли читают её как раньше.
 * SKU без привязки и товар компании без цены в $ не трогаются: себестоимость остаётся ручной.
 */

export type PaymentRate = { rate: number; day: string };

type RateEntry = { type: string; day: string; rate: unknown; createdAt?: Date | string | null };

/** Курс последней оплаты компании: самая поздняя по дню, в один день — записанная позже. */
export function latestPaymentRate(entries: RateEntry[]): PaymentRate | null {
  const time = (entry: RateEntry) => (entry.createdAt ? new Date(entry.createdAt).getTime() || 0 : 0);
  const payments = entries
    .filter((entry) => entry.type === 'PAYMENT' && Number(entry.rate) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(entry.day))
    .sort((a, b) => b.day.localeCompare(a.day) || time(b) - time(a));
  return payments.length ? { rate: Number(payments[0].rate), day: payments[0].day } : null;
}

/** Цена в $ × курс, до целого сума. Нет цены или курса — null: 0 не подставляется. */
export function boundCostAmount(priceUsd: unknown, rate: unknown): number | null {
  if (priceUsd === null || priceUsd === undefined || rate === null || rate === undefined) return null;
  const usd = Number(priceUsd);
  const course = Number(rate);
  if (!(usd > 0) || !(course > 0)) return null;
  return Math.round(usd * course);
}

export type BoundSku = { skuId: string; supplierItemCode: number | null | undefined; amount: number | null };
export type BoundCostChange = { skuId: string; code: number; priceUsd: number; from: number | null; to: number };

/** Какие себестоимости надо переписать: привязанные SKU, у которых сумма не равна «цена в $ × курс». */
export function boundCostChanges(skus: BoundSku[], priceUsdByCode: Map<number, number | null>, rate: number | null | undefined): BoundCostChange[] {
  const changes: BoundCostChange[] = [];
  for (const sku of skus) {
    const code = sku.supplierItemCode;
    if (code === null || code === undefined) continue;
    const priceUsd = priceUsdByCode.get(code);
    const to = boundCostAmount(priceUsd, rate);
    if (to === null || to === sku.amount) continue;
    changes.push({ skuId: sku.skuId, code, priceUsd: Number(priceUsd), from: sku.amount, to });
  }
  return changes;
}
