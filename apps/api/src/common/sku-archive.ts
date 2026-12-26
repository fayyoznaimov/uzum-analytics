/**
 * SKU, которого в продаже больше нет: в списках для работы (себестоимость) он только мешает.
 * Владелец 26.12.2026: «Нахрен туда кидать архивных?» — на экране висели старые «банный» и «лицевой» J471.
 *
 * Uzum сообщает об архиве по-разному:
 *  - у SKU — `archived: true` или статус ARCHIVED;
 *  - у архивной карточки — статус ARCHIVED, а список SKU приходит пустым, поэтому сами SKU в базе остаются со старым статусом;
 *  - снятые с карточки варианты просто пропадают из `skuList` последнего ответа.
 * Пока на складе есть хоть одна штука, SKU не прячем: иначе остаток и деньги в нём исчезли бы из итогов.
 */
export type ArchiveInput = { externalId: string; stock: number; raw?: unknown; productRaw?: unknown };

const status = (raw: unknown) => String((raw as any)?.status?.value ?? '').toUpperCase();

export function isArchivedSku({ externalId, stock, raw, productRaw }: ArchiveInput): boolean {
  if (stock > 0) return false;
  if ((raw as any)?.archived === true || status(raw) === 'ARCHIVED' || status(productRaw) === 'ARCHIVED') return true;
  const list = (productRaw as any)?.skuList;
  // Пустой список у живой карточки — скорее сбой ответа, чем архив: по нему не судим.
  if (!Array.isArray(list) || !list.length) return false;
  return !list.some((item: any) => String(item?.skuId ?? item?.id ?? '') === externalId);
}
