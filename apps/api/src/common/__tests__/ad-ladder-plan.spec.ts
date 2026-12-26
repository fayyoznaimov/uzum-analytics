import { describe, expect, it } from 'vitest';
import { normalizeQuery } from '../ad-bot';
import { AD_LADDER_DEFAULTS } from '../ad-ladder';
import { AD_CAMPAIGN_PRODUCT, AD_LADDER_CAP_TESTS, AD_LADDER_DEFAULT_CAMPAIGNS, AD_LADDER_FOCUS, AD_LADDER_HOLD_TOP, AD_LADDER_LAUNCH_UNTIL, AD_LADDER_NARROW, AD_LADDER_ORGANIC, AD_LADDER_YIELD, LADDER_CAMPAIGN_LABELS } from '../ad-ladder-plan';

/**
 * Проверка плана рекламы (common/ad-ladder-plan.ts) — только что записи целы: даты настоящие, кампании известны,
 * повторов нет, потолки в пределах. Что лестница делает с записью, проверяют правила (ad-ladder.spec.ts) на своих
 * примерах, поэтому новое решение владельца — одна запись в плане, а эти проверки трогать не нужно.
 */
const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;
const repeats = (keys: string[]) => keys.filter((key, index) => keys.indexOf(key) !== index);
const dated = [
  ...AD_LADDER_CAP_TESTS.map((row) => ({ where: `тест потолка ${row.campaignId} ${row.skuGroupId} «${row.query}»`, from: row.from, until: row.until })),
  ...AD_LADDER_FOCUS.map((row) => ({ where: `акцент ${row.campaignId} «${row.note}»`, from: undefined, until: row.until })),
  ...[...AD_LADDER_YIELD, ...AD_LADDER_ORGANIC].map((row) => ({ where: `уступка ${row.campaignId} «${row.note}»`, from: row.from, until: row.until })),
  ...Object.entries(AD_LADDER_LAUNCH_UNTIL).map(([id, until]) => ({ where: `льгота запуска ${id}`, from: undefined, until })),
];

describe('план рекламы лестницы', () => {
  it('даты — настоящие дни ГГГГ-ММ-ДД, начало не позже конца', () => {
    expect(dated.filter((row) => !isDay(row.until) || (row.from !== undefined && !isDay(row.from))).map((row) => row.where)).toEqual([]);
    expect(dated.filter((row) => row.from !== undefined && row.from > row.until).map((row) => row.where)).toEqual([]);
  });

  it('кампании известны: каждая запись — про кампанию лестницы, у каждой кампании есть короткое имя', () => {
    const known = new Set(AD_LADDER_DEFAULT_CAMPAIGNS);
    const used = [...AD_LADDER_CAP_TESTS, ...AD_LADDER_FOCUS, ...AD_LADDER_YIELD, ...AD_LADDER_ORGANIC].map((row) => row.campaignId)
      .concat(Object.keys(AD_LADDER_NARROW), Object.keys(AD_LADDER_LAUNCH_UNTIL), Object.keys(AD_LADDER_HOLD_TOP));
    expect([...new Set(used.filter((id) => !known.has(id)))]).toEqual([]);
    expect(AD_LADDER_DEFAULT_CAMPAIGNS.filter((id) => !LADDER_CAMPAIGN_LABELS[id])).toEqual([]);
    expect(AD_LADDER_DEFAULT_CAMPAIGNS.every((id) => /^\d+$/.test(id))).toBe(true);
    // У каждой кампании записана её карточка — иначе «Себестоимость» разделит её расход на весь магазин.
    expect(AD_LADDER_DEFAULT_CAMPAIGNS.filter((id) => !/^\d+$/.test(AD_CAMPAIGN_PRODUCT[id] ?? ''))).toEqual([]);
  });

  it('повторов нет: кампании, узкие ключи карточки, тесты потолков, органика', () => {
    expect(repeats(AD_LADDER_DEFAULT_CAMPAIGNS)).toEqual([]);
    for (const [id, row] of Object.entries(AD_LADDER_NARROW)) expect(repeats(row.queries.map(normalizeQuery)), `узкие ключи ${id}`).toEqual([]);
    expect(repeats(AD_LADDER_CAP_TESTS.map((row) => [row.campaignId, row.skuGroupId, normalizeQuery(row.query), row.from ?? '', row.until].join(' | ')))).toEqual([]);
    expect(repeats(AD_LADDER_ORGANIC.map((row) => `${row.campaignId} | ${row.query.source} | ${row.from}`))).toEqual([]);
  });

  it('числа в пределах: потолок ставки от 1 до общего потолка, ДРР от 1 до 100 %, цвет — номер группы SKU', () => {
    const maxBid = AD_LADDER_DEFAULTS.maxBid;
    const caps = [...AD_LADDER_CAP_TESTS, ...Object.values(AD_LADDER_NARROW), ...AD_LADDER_FOCUS.filter((row) => row.cap !== undefined)].map((row) => row.cap as number);
    expect(caps.filter((cap) => !Number.isFinite(cap) || cap <= 0 || cap > maxBid)).toEqual([]);
    const drrs = [...AD_LADDER_CAP_TESTS, ...Object.values(AD_LADDER_NARROW), ...AD_LADDER_FOCUS].map((row) => row.maxDrr);
    expect(drrs.filter((drr) => !(drr > 0 && drr <= 100))).toEqual([]);
    expect(AD_LADDER_CAP_TESTS.filter((row) => !/^\d+$/.test(row.skuGroupId)).map((row) => row.skuGroupId)).toEqual([]);
    expect(Object.entries(AD_LADDER_NARROW).filter(([, row]) => !row.queries.length).map(([id]) => id)).toEqual([]);
    expect(Object.entries(AD_LADDER_HOLD_TOP).filter(([, colors]) => !(Number.isInteger(colors) && colors >= 1))).toEqual([]);
  });
});
