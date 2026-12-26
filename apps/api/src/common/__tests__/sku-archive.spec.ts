import { describe, expect, it } from 'vitest';
import { isArchivedSku } from '../sku-archive';

const live = { status: { value: 'IN_STOCK' }, skuList: [{ skuId: 1 }, { skuId: 2 }] };

describe('isArchivedSku', () => {
  it('архивный SKU живой карточки — по флагу или по статусу', () => {
    expect(isArchivedSku({ externalId: '1', stock: 0, raw: { archived: true }, productRaw: live })).toBe(true);
    expect(isArchivedSku({ externalId: '1', stock: 0, raw: { archived: false, status: { value: 'ARCHIVED' } }, productRaw: live })).toBe(true);
  });

  it('кончившийся и заблокированный SKU — не архив', () => {
    expect(isArchivedSku({ externalId: '1', stock: 0, raw: { archived: false, status: { value: 'RUN_OUT' } }, productRaw: live })).toBe(false);
    expect(isArchivedSku({ externalId: '2', stock: 0, raw: { archived: false, blocked: true, status: { value: 'BLOCKED' } }, productRaw: live })).toBe(false);
  });

  it('карточка в архиве: список SKU пуст, у самих SKU статус старый', () => {
    expect(isArchivedSku({ externalId: '7', stock: 0, raw: { archived: false, status: { value: 'DRAFT' } }, productRaw: { status: { value: 'ARCHIVED' }, skuList: [] } })).toBe(true);
  });

  it('SKU снят с карточки — в последнем ответе Uzum его нет', () => {
    expect(isArchivedSku({ externalId: '3', stock: 0, raw: { archived: false, status: { value: 'RUN_OUT' } }, productRaw: live })).toBe(true);
  });

  it('пустой список SKU у живой карточки и отсутствие данных — не повод прятать', () => {
    expect(isArchivedSku({ externalId: '3', stock: 0, raw: {}, productRaw: { status: { value: 'IN_STOCK' }, skuList: [] } })).toBe(false);
    expect(isArchivedSku({ externalId: '3', stock: 0 })).toBe(false);
  });

  it('пока есть остаток, SKU виден всегда', () => {
    expect(isArchivedSku({ externalId: '1', stock: 2, raw: { archived: true }, productRaw: live })).toBe(false);
  });
});
