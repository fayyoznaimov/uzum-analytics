import { LossInput, lossRow, mergeLossInputs } from './inventory-losses';

/**
 * Где сейчас штуки каждой номенклатуры. Владелец 22.12.2026: «какой номенклатуры сколько штук осталось, сколько
 * в пути, сколько от клиента, или лучше сколько на стороне маркетплейса и сколько ждут выкупа».
 *
 *  - «на складе» — quantityActive Uzum: можно купить прямо сейчас;
 *  - «ждут выкупа» — заказы WAITING: едут к покупателю или лежат в пункте выдачи. В остаток на складе они уже не
 *    входят (сверка 22.12.2026: у халата и кухонных принято = на складе + ждут + продано + едут обратно, до штуки);
 *  - «едут обратно» — расчёт, а не поле Uzum: отказы и возвраты он помечает сразу, а о приёмке на склад не сообщает.
 *    Это разница «принято − продано − ждут − на складе − брак», но не больше отменённого и возвращённого за последние
 *    30 дней; остальное — экран «Потери». Продано больше, чем принято по накладным в базе, — null («не видно»), не 0.
 */
export type WhereInput = LossInput & {
  productId: string;
  productExternalId: string;
  color: string | null;
  size: string | null;
};

export type WhereRow = {
  skuId: string;
  sellerSku: string;
  color: string | null;
  size: string | null;
  stock: number;
  waiting: number;
  returning: number | null;
  defective: number;
  /** На стороне Uzum без брака: на складе + ждут выкупа + едут обратно (если известно). */
  total: number;
};

/** Как карточки называет владелец; кода нет в списке — показываем сам код из артикула. */
const CARD_NAMES: Record<string, string> = {
  HAVANA: 'HAVANA', HAVANASAUNA: 'HAVANA сауна', J538: 'J538 Сердечки', PLED: 'Плед', YD: 'YD плед-полотенце',
  HALAT: 'Халат', КУХФИБРА: 'Кухонное круглое', KRUG70: 'Кухонное круглое (старая карточка)',
};

export function cardName(sellerSku: string): string {
  const parts = String(sellerSku ?? '').trim().split('-');
  const code = (parts.length > 1 ? parts[1] : parts[0]).trim().toUpperCase();
  return CARD_NAMES[code] ?? (code || 'Без артикула');
}

const label = (value: unknown) => String(value ?? '')
  .replace(/(\d)\s*[xх×]\s*(?=\d)/giu, '$1×')
  .replace(/\bsm\b/giu, 'см')
  .replace(/\s+/gu, ' ')
  .trim();

/** Цвет и размер по-русски из characteristicsList Uzum: «Цвет» — цвет, остальные характеристики — размер. */
export function skuTraits(raw: unknown): { color: string | null; size: string | null } {
  const list = (raw as any)?.characteristicsList;
  const colors: string[] = [];
  const sizes: string[] = [];
  for (const item of Array.isArray(list) ? list : []) {
    const value = label(item?.characteristicValue?.ru ?? item?.characteristicValue?.uz);
    if (!value) continue;
    (/^цвет/iu.test(String(item?.characteristicTitle?.ru ?? '')) ? colors : sizes).push(value);
  }
  return { color: colors.join(', ') || null, size: sizes.join(', ') || null };
}

type Totals = Pick<WhereRow, 'stock' | 'waiting' | 'defective' | 'total'> & {
  returning: number;
  /** У скольких номенклатур «едут обратно» не видно — в сумму они не входят. */
  returningUnknown: number;
  /** Кончились на складе. */
  soldOut: number;
  skus: number;
};

function totals(rows: WhereRow[]): Totals {
  const sum = (key: 'stock' | 'waiting' | 'defective' | 'total') => rows.reduce((acc, row) => acc + row[key], 0);
  return {
    stock: sum('stock'), waiting: sum('waiting'), defective: sum('defective'), total: sum('total'),
    returning: rows.reduce((acc, row) => acc + (row.returning ?? 0), 0),
    returningUnknown: rows.filter((row) => row.returning === null).length,
    soldOut: rows.filter((row) => row.stock === 0).length,
    skus: rows.length,
  };
}

export function stockWhere(inputs: WhereInput[]) {
  const cards = new Map<string, { productId: string; externalId: string; title: string; rows: WhereRow[] }>();
  // Старый и новый SKU одного товара — одна строка, как в «Потерях». Никогда не привозили и не продавали — не показываем.
  for (const input of mergeLossInputs(inputs)) {
    if (!(input.accepted > 0 || input.sold > 0 || input.stock > 0 || input.inOrders > 0)) continue;
    const { gap } = lossRow(input);
    const returning = gap < 0 ? null : Math.min(gap, Math.max(0, input.maybeReturning));
    const card = cards.get(input.productId) ?? { productId: input.productId, externalId: input.productExternalId, title: input.title, rows: [] };
    card.rows.push({
      skuId: input.skuId, sellerSku: input.sellerSku, color: input.color, size: input.size,
      stock: input.stock, waiting: input.inOrders, returning, defective: input.defective ?? 0,
      total: input.stock + input.inOrders + (returning ?? 0),
    });
    cards.set(input.productId, card);
  }
  const list = [...cards.values()].map((card) => {
    const rows = card.rows.sort((a, b) => (a.size ?? '').localeCompare(b.size ?? '', 'ru', { numeric: true }) || b.total - a.total || a.sellerSku.localeCompare(b.sellerSku, 'ru'));
    return { ...card, name: cardName(rows[0].sellerSku), ...totals(rows), rows };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ru'));
  return { cards: list, summary: totals(list.flatMap((card) => card.rows)) };
}
