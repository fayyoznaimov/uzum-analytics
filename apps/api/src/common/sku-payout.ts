export type SkuPayoutObservation = {
  issuedAt: Date;
  itemGross: number;
  orderGross: number;
  orderPayout: number;
  quantity: number;
  /** Сколько штук заказа вернули: выплату и логистику Uzum отдаёт уже без них, а сумма заказа остаётся за все штуки. */
  returnedUnits?: number;
  /** Логистика Uzum по заказу (за выкупленные штуки); null — Uzum её не сообщил. */
  orderLogistics?: number | null;
  /** Продажа другого цвета той же карточки и того же размера: комиссия и логистика у него те же. */
  sibling?: boolean;
};

export type CurrentSkuPayout = {
  amount: number;
  /**
   * orders-api-current-price — выплата Uzum по недавней продаже этого SKU по текущей цене;
   * commission-logistics — расчёт для текущей цены: цена − комиссия − логистика последней продажи;
   * orders-api-latest-price — выплата по последней продаже, цена тогда была другой;
   * fallback — продаж не было: цена − запасной процент комиссии, без логистики.
   */
  source: 'orders-api-current-price' | 'commission-logistics' | 'orders-api-latest-price' | 'fallback';
  sourcePrice: number | null;
  sourceIssuedAt: Date | null;
  /** Для расчёта: какой процент комиссии и какая логистика на штуку взяты. */
  commissionPercent: number | null;
  logistics: number | null;
  /** Логистика взята из продажи другого цвета того же размера. */
  fromSibling: boolean;
};

export type SkuPayoutOptions = {
  /** Комиссия SKU из кабинета Uzum, %. Без неё процент берётся из последней продажи. */
  commissionPercent?: number | null;
  now?: Date;
  /** Старше этого продажа по текущей цене уже не факт: комиссия и логистика Uzum меняются. */
  factMaxAgeDays?: number;
};

const moneyMatches = (left: number, right: number) => Math.abs(left - right) < 0.01;
const validPercent = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed > 0 && parsed < 60 ? parsed : null;
};

/**
 * Сколько Uzum выдаст продавцу за штуку по текущей цене (экран «Себестоимость»).
 *
 * Выплата = цена − комиссия − логистика: на заказах 26.12.2026 это сходится с Uzum до сума.
 * До 26.12.2026 выплата заказа делилась на заказанные штуки, а Uzum отдаёт её без возвращённых: заказ из двух штук
 * с одним возвратом показывал половину выплаты за штуку и ложный убыток. А SKU без продажи по текущей цене получал
 * выплату от прежней цены (после снижения цены — завышенную) или «цена − запасной процент» без логистики.
 */
export function selectCurrentSkuPayout(
  currentPrice: number,
  observations: SkuPayoutObservation[],
  fallbackCommissionPercent: number,
  options: SkuPayoutOptions = {},
): CurrentSkuPayout {
  const now = options.now ?? new Date();
  const factCutoff = now.getTime() - Math.max(0, options.factMaxAgeDays ?? 30) * 86_400_000;
  const valid = observations
    .map((row) => ({ ...row, sold: row.quantity - Math.max(0, row.returnedUnits ?? 0) }))
    .filter((row) => row.quantity > 0 && row.sold > 0 && row.itemGross > 0 && row.orderGross > 0 && row.orderPayout > 0 && row.orderPayout <= row.orderGross)
    .map((row) => {
      const share = Math.min(1, row.itemGross / row.orderGross);
      const logistics = row.orderLogistics !== null && row.orderLogistics !== undefined && row.orderLogistics > 0 ? row.orderLogistics * share / row.sold : null;
      return { ...row, sourcePrice: row.itemGross / row.quantity, amount: row.orderPayout * share / row.sold, logistics };
    })
    .sort((left, right) => right.issuedAt.getTime() - left.issuedAt.getTime());
  const own = valid.filter((row) => !row.sibling);
  const fact = (row: (typeof valid)[number], source: CurrentSkuPayout['source']): CurrentSkuPayout => ({
    amount: row.amount, source, sourcePrice: row.sourcePrice, sourceIssuedAt: row.issuedAt, commissionPercent: null, logistics: row.logistics, fromSibling: false,
  });

  const atCurrentPrice = own.filter((row) => moneyMatches(row.sourcePrice, currentPrice));
  const fresh = atCurrentPrice.find((row) => row.issuedAt.getTime() >= factCutoff);
  if (fresh) return fact(fresh, 'orders-api-current-price');

  // Нет свежей продажи по этой цене — считаем: логистика из последней продажи этого SKU, а без неё —
  // соседнего цвета того же размера; комиссия — из кабинета, а без неё — из той же продажи.
  const basis = own.find((row) => row.logistics !== null) ?? valid.find((row) => row.logistics !== null);
  if (basis && basis.logistics !== null && currentPrice > 0) {
    const commissionPercent = validPercent(options.commissionPercent)
      ?? validPercent((basis.sourcePrice - basis.amount - basis.logistics) / basis.sourcePrice * 100);
    const amount = commissionPercent === null ? 0 : currentPrice * (1 - commissionPercent / 100) - basis.logistics;
    if (commissionPercent !== null && amount > 0) {
      return {
        amount, source: 'commission-logistics', sourcePrice: basis.sourcePrice, sourceIssuedAt: basis.issuedAt,
        commissionPercent, logistics: basis.logistics, fromSibling: Boolean(basis.sibling),
      };
    }
  }

  if (atCurrentPrice[0]) return fact(atCurrentPrice[0], 'orders-api-current-price');
  if (own[0]) return fact(own[0], 'orders-api-latest-price');

  return {
    amount: currentPrice * (1 - fallbackCommissionPercent / 100),
    source: 'fallback',
    sourcePrice: null,
    sourceIssuedAt: null,
    commissionPercent: null,
    logistics: null,
    fromSibling: false,
  };
}
