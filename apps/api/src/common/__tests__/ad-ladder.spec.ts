import { describe, expect, it } from 'vitest';
import { activeCapTests, activeFocus, activeYield, colourStockBlock, focusDrr, focusFor, colourTitle, formatCampaignSummary, formatLadderDetails, formatLadderReport, launchCampaigns, LadderCapTest, ladderDrrVerdict, LadderFocus, ladderKey, LadderNarrow, ladderQueryClass, LadderKeyword, LadderYield, narrowClass, planLadderBids as planBids, skuSizeKind, sumLadderStats } from '../ad-ladder';
import { BidLadderStep } from '../auto-bidder';

/**
 * Пример плана для проверок правил — свои данные, а не сегодняшний план (common/ad-ladder-plan.ts), поэтому новое решение
 * по рекламе эти проверки не ломает. Строки взяты из прошлых решений владельца (с теми датами), чтобы примеры были
 * жизненными; узкие ключи — только фразы, которые встречаются в проверках. Сам план проверяет ad-ladder-plan.spec.ts.
 */
const BIG = /(саун|бан[яи]|бассейн|sauna|basseyn|banya|katta|100 ?[xх]? ?150|больш)/;
const EX = {
  narrow: {
    '286528': { cap: 30_000, maxDrr: 9, queries: ['полотенце банное мужское', 'полотенце для лица', 'полотенце для рук', 'полотенце банное для тела'] },
    '305122': { cap: 30_000, maxDrr: 10, queries: ['полотенце для рук', 'набор полотенец'] },
    '305324': { cap: 30_000, maxDrr: 13, queries: ['полотенце для бассейна'] },
    '305326': { cap: 30_000, maxDrr: 9, queries: ['плед маленький'] },
    '332097': { cap: 45_000, maxDrr: 9, queries: ['sauna sochiq', 'полотенце 100х150', 'sochiq 100x150', 'katta hammom sochiq', 'basseyn sochiq', 'полотенце для бассейна', 'полотенце для бани', 'полотенце для сауны', 'большое полотенце', 'полотенце банное большое'] },
    '337334': { cap: 60_000, maxDrr: 12, queries: ['детское полотенце', 'sochiqlar yuz uchun', 'ona bola sochiqlar'] },
    '357288': { cap: 70_000, maxDrr: 15, queries: ['банный халат', 'халат мужской', 'bani xalat', 'халат в подарок'] },
    '357289': { cap: 70_000, maxDrr: 15, queries: ['полотенце для кухни'] },
  } as Record<string, LadderNarrow>,
  capTests: [
    { campaignId: '305324', skuGroupId: '5326345', query: 'полотенце банное', cap: 60_000, maxDrr: 15, until: '2026-12-31' },
    { campaignId: '305122', skuGroupId: '5374108', query: 'полотенце для лица', cap: 40_000, maxDrr: 15, from: '2026-12-19', until: '2026-12-31' },
    { campaignId: '305122', skuGroupId: '5374108', query: 'sochiq', cap: 30_000, maxDrr: 12, from: '2026-12-19', until: '2026-12-31' },
    { campaignId: '286528', skuGroupId: '5856539', query: 'yangi yil sochiqlari', cap: 30_000, maxDrr: 15, from: '2026-12-19', until: '2026-12-31' },
  ] as LadderCapTest[],
  focus: [
    { campaignId: '337334', maxDrr: 20, cap: 45_000, until: '2026-12-03', note: 'Сердечки: топ-10, ставка до 45 000' },
    { campaignId: '337334', broadOnly: true, reach: 80, cap: 70_000, maxDrr: 20, until: '2026-11-15', note: 'Сердечки, тест: широкие фразы на 80 % охвата' },
    { campaignId: '332097', maxDrr: 15, until: '2026-12-31', note: 'сауна 100×150' },
    { campaignId: '305122', query: BIG, maxDrr: 15, until: '2026-12-03', note: 'J471 100×150' },
    { campaignId: '305324', query: BIG, maxDrr: 15, until: '2026-12-03', note: 'J403 100×150' },
    { campaignId: '350238', maxDrr: 20, cap: 70_000, colors: 2, until: '2026-12-31', note: 'Новый плед: два цвета' },
    { campaignId: '357288', query: /^(банный халат|халат банный|халат махровый|махровый халат|hammom xalatlari)$/, maxDrr: 15, cap: 70_000, colors: 2, hold: true, until: '2026-12-31', note: 'Халат: общие фразы — белому и тёмно-синему' },
  ] as LadderFocus[],
  /** Две уступки сауне и четыре пары органики (HAVANA 14.12, новый плед 16.12). */
  yields: [
    { campaignId: '305122', query: BIG, from: '2026-12-04', until: '2026-12-31', to: 'сауне', note: 'J471: фразы про 100×150 отданы сауне' },
    { campaignId: '305324', query: BIG, from: '2026-12-04', until: '2026-12-31', to: 'сауне', note: 'J403: фразы про 100×150 отданы сауне' },
    { campaignId: '286528', query: /^sochiq yuz va hammom$/, from: '2026-12-14', until: '2026-12-21', to: 'органике (карточка 7-я без рекламы, 14.12)', note: 'в органике 7-я: «sochiq yuz va hammom»' },
    { campaignId: '350238', query: /^плед на диван$/, from: '2026-12-16', until: '2026-12-23', to: 'органике (карточка 2-я без рекламы, 16.12)', note: 'в органике 2-я: «плед на диван»' },
    { campaignId: '350238', query: /^плед на кровать$/, from: '2026-12-16', until: '2026-12-23', to: 'органике (карточка 4-я без рекламы, 16.12)', note: 'в органике 4-я: «плед на кровать»' },
    { campaignId: '350238', query: /^плед для дивана$/, from: '2026-12-16', until: '2026-12-23', to: 'органике (карточка 7-я без рекламы, 16.12)', note: 'в органике 7-я: «плед для дивана»' },
  ] as LadderYield[],
  launch: { '337334': '2026-11-15', '350238': '2026-11-30', '357288': '2026-12-30', '357289': '2026-12-30' } as Record<string, string>,
};
/** В проверках узкие ключи по умолчанию — из примера (в сервисе план передаётся явно). */
const planLadderBids: typeof planBids = (keywords, cfg, recent, launch, hold, tests, narrow = EX.narrow, focus, yields) => planBids(keywords, cfg, recent, launch, hold, tests, narrow, focus, yields);

/** Лестница кабинета: позиции 4…51 ↔ 100…20 % показов, цена топ-10 (позиция 9) = top10. */
const ladder = (top10: number): BidLadderStep[] => [
  { position: 4, cpm: Math.round(top10 * 1.15), impressionPercent: 100 },
  { position: 5, cpm: Math.round(top10 * 1.1), impressionPercent: 90 },
  { position: 7, cpm: Math.round(top10 * 1.05), impressionPercent: 80 },
  { position: 9, cpm: top10, impressionPercent: 70 },
  { position: 13, cpm: Math.round(top10 * 0.85), impressionPercent: 60 },
  { position: 19, cpm: Math.round(top10 * 0.7), impressionPercent: 50 },
];
const kw = (skuGroupId: string, query: string, cpm: number, top10: number | null): LadderKeyword => ({
  campaignId: '286528', campaignName: 'HAVANA', adId: `${skuGroupId}-${query}`, skuGroupId, query, cpm, stopWords: [], ladder: top10 === null ? null : ladder(top10),
});
const actions = (rows: LadderKeyword[]) => planLadderBids(rows).filter((row) => row.action).map((row) => [row.keyword.skuGroupId, row.action?.kind, row.action?.newCpm]);

describe('лестница ставок', () => {
  it('классы запросов: банные и наборы, лицевые, остальные', () => {
    expect(ladderQueryClass('Набор полотенец').name).toBe('наборы, комплекты, сауна');
    expect(ladderQueryClass('комплект полотенец').cap).toBe(70_000);
    expect(ladderQueryClass('полотенце для сауны').name).toBe('наборы, комплекты, сауна');
    expect(ladderQueryClass("sochiq to'plami").name).toBe('наборы, комплекты, сауна');
    expect(ladderQueryClass('sochiq nabor').name).toBe('наборы, комплекты, сауна');
    for (const q of ['полотенце для бани', 'katta hammom sochiq', 'sochiq 100x150', 'полотенце 100х150', 'полотенце для бассейна', 'basseyn sochiq']) expect(ladderQueryClass(q).name).toBe('наборы, комплекты, сауна');
    expect(ladderQueryClass('sochiq yuz va hammom').name).toBe('остальные');
    expect(ladderQueryClass('полотенце для лица').cap).toBe(40_000);
    expect(ladderQueryClass('sochiq').colors).toBe(2);
    expect(ladderQueryClass('полотенце банное для тела').name).toBe('банные');
    expect(ladderQueryClass('vanna sochiq').cap).toBe(20_000);
  });

  it('один цвет на карточку: самый дешёвый в топ-10 с запасом 3 %, второй — только если сам продаёт (05.12.2026)', () => {
    const rows = [
      kw('khaki', 'полотенце банное', 55_000, 45_760), // переплата больше 10 % → 47 500
      kw('white', 'полотенце банное', 51_000, 54_576), // второй цвет без своих продаж — не поднимаем
      kw('chrome', 'полотенце банное', 51_000, 57_181), // ниже топ-10 — не трогаем
      kw('milk', 'полотенце банное', 62_000, 61_435), // в топ-10 сам — опустить ниже топ-10
    ];
    expect(actions(rows)).toEqual([['khaki', 'LOWER', 47_500], ['milk', 'LOWER', 60_500]]);
    expect(formatLadderReport(planLadderBids(rows), { apply: true })).toContain('Лестница: в топ-10 1 из 1 пар «цвет + запрос»; правок сейчас: 2.');
    // Белый сам продаёт (3 продажи, ДРР 3,3 %) — он первый, хаки без продаж уходит ниже топ-10.
    const sells = (sold: number) => ({ impressions: 800, clicks: 15, sold, revenue: sold * 100_000, spend: 10_000, position: null });
    const proven = rows.map((row) => (row.skuGroupId === 'white' ? { ...row, stats7: sells(3) } : row));
    expect(actions(proven)).toEqual([['white', 'RAISE', 56_500], ['khaki', 'LOWER', 45_000], ['milk', 'LOWER', 60_500]]);
    // Продают оба — оба в топ-10 (до числа цветов класса).
    const both = proven.map((row) => (row.skuGroupId === 'khaki' ? { ...row, stats7: sells(1) } : row));
    expect(actions(both)).toEqual([['white', 'RAISE', 56_500], ['khaki', 'LOWER', 47_500], ['milk', 'LOWER', 60_500]]);
  });

  it('потолок класса: дорогой топ-10 не покупаем; дешёвый топ — больше не повод брать второй цвет; без лестницы — без правок', () => {
    expect(actions([kw('blue', 'полотенце банное', 50_000, 63_363)])).toEqual([]);
    // До 05.12.2026 «b» с топ-10 дешевле 15 000 шёл в топ сверх числа цветов.
    expect(actions([kw('a', 'vanna sochiq', 9_500, 11_965), kw('b', 'vanna sochiq', 9_500, 14_000), kw('c', 'vanna sochiq', 9_500, 19_000)]))
      .toEqual([['a', 'RAISE', 12_500]]);
    // «b» стоит в топ-10 сам, но не продаёт — ниже топ-10.
    expect(actions([kw('a', 'sochiq', 9_500, 11_965), kw('b', 'sochiq', 17_000, 16_038), kw('c', 'sochiq', 15_000, 22_099)]))
      .toEqual([['a', 'RAISE', 12_500], ['b', 'LOWER', 15_500]]);
    expect(actions([kw('a', 'yuz sochiqlar', 9_500, 29_958)])).toEqual([]);
    expect(actions([kw('a', 'sochiqlar', 15_000, null)])).toEqual([]);
  });

  it('мелкая разница не дёргает объявление; ставка в топ-10 без переплаты остаётся', () => {
    expect(actions([kw('a', 'набор полотенец', 13_000, 12_029)])).toEqual([]);
    expect(actions([kw('a', 'набор полотенец', 35_000, 12_029)])).toEqual([['a', 'LOWER', 12_500]]);
  });

  it('сверка каждый час: переплата до 10 % не трогается, после правки слово 2 часа не дёргаем — кроме выпадения из топ-10', () => {
    expect(actions([kw('a', 'полотенце банное', 51_000, 45_760)])).toEqual([]);
    const over = kw('a', 'полотенце банное', 60_000, 45_760);
    const out = kw('b', 'полотенце банное', 40_000, 47_000);
    const recent = new Set([ladderKey(over), ladderKey(out)]);
    const plan = (row: LadderKeyword, keys?: Set<string>) => planLadderBids([row], undefined, keys).filter((d) => d.action).map((d) => [d.keyword.skuGroupId, d.action?.newCpm]);
    expect(plan(over, recent)).toEqual([]); // переплата в паузе после правки — ждём
    expect(plan(over)).toEqual([['a', 47_500]]);
    expect(plan(out, recent)).toEqual([['b', 48_500]]); // выпал из топ-10 — поднимаем и в паузе
  });

  it('ДРР за 7 дней: мало данных — не судим; выше потолка — не в топе; вдвое выше или без продаж — на минимум', () => {
    const st = (spend: number, revenue: number, sold: number, clicks = 10) => ({ impressions: 1000, clicks, sold, revenue, spend, position: null });
    expect(ladderDrrVerdict(st(20_000, 100_000, 1), 10).blocked).toBeNull(); // мало данных
    expect(ladderDrrVerdict(st(40_000, 300_000, 2), 10).blocked).toMatch(/ДРР 13\.3/);
    expect(ladderDrrVerdict(st(40_000, 300_000, 2), 15).blocked).toBeNull(); // потолок выше ДРР — слово в порядке
    expect(ladderQueryClass('комплект полотенец').maxDrr).toBe(10); // наборы, комплекты, сауна — 10 % (владелец 17.10)
    expect(ladderDrrVerdict(st(60_000, 0, 0), 10)).toMatchObject({ severe: true });
    const rich = { ...kw('a', 'полотенце банное', 48_000, 45_760), stats7: st(40_000, 160_000, 1) }; // ДРР 25 % — вдвое выше 10 %
    const ok = { ...kw('b', 'полотенце банное', 40_000, 47_000), stats7: st(40_000, 800_000, 5) };
    const decisions = planLadderBids([rich, ok]);
    expect(decisions.map((row) => [row.keyword.skuGroupId, row.role, row.action?.newCpm ?? null])).toEqual([['b', 'top', 48_500], ['a', 'other', 9_500]]);
    expect(formatLadderReport(decisions, { apply: true })).toContain('по ДРР из топа сняты 1');
    expect(formatLadderDetails(decisions)).toContain('Не окупаются, из топ-10 убраны (1):\n  HAVANA a «полотенце банное» — ДРР 25.0 % > 10 %');
  });

  it('ДРР по запросу целиком: расход, разбитый на цвета, не прячется под порогом данных одного цвета', () => {
    const st = (spend: number, revenue: number, sold: number) => ({ impressions: 400, clicks: 15, sold, revenue, spend, position: null });
    // 19–25.10 HAVANA «банное полотенце»: 65 000 на четыре цвета, ни один не набрал 30 000; ДРР запроса 11,3 % > 10 %.
    const chrome = { ...kw('chrome', 'банное полотенце', 51_500, 50_000), stats7: st(24_000, 458_000, 3) }; // сам окупается — 5,2 %
    const khaki = { ...kw('khaki', 'банное полотенце', 47_000, 45_000), stats7: st(16_000, 0, 0) };
    const white = { ...kw('white', 'банное полотенце', 40_000, 52_000), stats7: st(15_000, 59_000, 1) };
    const milk = { ...kw('milk', 'банное полотенце', 50_000, 48_000), stats7: st(10_000, 60_000, 1) };
    expect(sumLadderStats([chrome.stats7, khaki.stats7, null])).toMatchObject({ spend: 40_000, revenue: 458_000, sold: 3 });
    const decisions = planLadderBids([chrome, khaki, white, milk]);
    expect(decisions.map((row) => [row.keyword.skuGroupId, row.role, row.action?.newCpm ?? null])).toEqual([
      ['chrome', 'top', null], ['khaki', 'other', 44_500], ['milk', 'other', 47_500], ['white', 'other', null],
    ]);
    expect(decisions[1].blocked).toBe('по запросу (все цвета) ДРР 11.3 % > 10 %');
    // без статистики — один самый дешёвый цвет в топ-10
    expect(planLadderBids([chrome, khaki, white, milk].map((row) => ({ ...row, stats7: null }))).filter((row) => row.role === 'top').map((row) => row.keyword.skuGroupId)).toEqual(['khaki']);
    // расход запроса ≥ 50 000 без продаж — всем цветам минимальная ставка
    const a = { ...kw('a', 'полотенце банное', 30_000, 28_000), stats7: st(26_000, 0, 0) };
    const b = { ...kw('b', 'полотенце банное', 31_000, 29_000), stats7: st(26_000, 0, 0) };
    expect(actions([a, b])).toEqual([['a', 'LOWER', 9_500], ['b', 'LOWER', 9_500]]);
  });

  it('остаток размера: цвет без размера запроса не боевой и идёт на минимум, топ-10 — следующим цветам (J403 03.11)', () => {
    expect(['БЕЛЫЙ-Банный', 'СЕРЫЙ-70 x140', 'КРЕМОВ-банны', 'РОЗОВ-Микс', 'БЕЖЕВ-Havana', 'ГОЛУБ-комплек', 'БЕЛЫЙ-Сауна', 'НГОЛУБ-сауна', 'СЕРЫЙ-лицево', 'БЕЛЫЙ-50 x 90', 'ГОЛУБ-салфетк', 'beach', 'БЕЛЫЙ'].map(skuSizeKind))
      .toEqual(['bath', 'bath', 'bath', 'set', 'set', 'set', 'big', 'big', 'face', 'face', 'hand', 'big', null]);
    const white = [{ title: 'БЕЛЫЙ-Банный', quantity: 0 }, { title: 'БЕЛЫЙ-Лицевой', quantity: 20 }, { title: 'БЕЛЫЙ-Микс', quantity: 0 }, { title: 'БЕЛЫЙ-Сауна', quantity: 9 }];
    expect(colourStockBlock('полотенце банное', white)).toBe('у цвета нет банного в наличии');
    expect(colourStockBlock('sochiq yuz va hammom', white)).toBe('у цвета нет банного в наличии');
    expect(colourStockBlock('Набор полотенец', white)).toBe('у цвета нет наборов в наличии');
    expect(colourStockBlock("sochiq to'plami", white)).toBe('у цвета нет наборов в наличии');
    for (const q of ['полотенце для лица', 'полотенце для сауны', 'полотенце для бани', 'полотенце']) expect(colourStockBlock(q, white)).toBeNull();
    // у HAVANA 100×150 нет вовсе — фраза про баню выбрана сознательно; нет данных об остатке — не блокируем
    expect(colourStockBlock('полотенце для бани', [{ title: 'БЕЛЫЙ-50 x 90', quantity: 29 }, { title: 'БЕЛЫЙ-70 x140', quantity: 0 }])).toBeNull();
    expect(colourStockBlock('полотенце банное', null)).toBeNull();
    // сауна 2263224: у цвета один SKU без размера в названии
    expect(colourStockBlock('sauna sochiq', [{ title: 'СВЕТКОР', quantity: 0 }])).toBe('у цвета нет остатка');
    expect(colourStockBlock('sauna sochiq', [{ title: 'СВЕТКОР', quantity: 2 }])).toBeNull();
    // белый — самый дешёвый топ-10, но без 70×140: на минимум даже в паузе после правки, боевые — серый и розовый
    const w = { ...kw('white', 'полотенце банное', 60_000, 45_000), skus: white };
    const grey = { ...kw('grey', 'полотенце банное', 15_000, 50_000), skus: [{ title: 'СЕРЫЙ-Банный', quantity: 8 }] };
    const pink = { ...kw('pink', 'полотенце банное', 37_500, 52_000), skus: [{ title: 'РОЗОВ-Банный', quantity: 9 }] };
    const decisions = planLadderBids([w, grey, pink], undefined, new Set([ladderKey(w)]));
    expect(decisions.map((row) => [row.keyword.skuGroupId, row.role, row.action?.newCpm ?? null])).toEqual([['white', 'other', 9_500], ['grey', 'top', 51_500], ['pink', 'other', null]]);
    expect(decisions[0]).toMatchObject({ noStock: 'у цвета нет банного в наличии', blocked: null });
    expect(decisions[0].action?.reason).toBe('лестница: у цвета нет банного в наличии — ставка на минимум');
    const report = formatLadderReport(decisions, { apply: true, titles: new Map([['white', 'белый']]) });
    expect(report).toContain('⚠ Нет или меньше 5 шт, реклама на минимуме: HAVANA: белый (банное)');
    expect(report).not.toContain('по ДРР');
    expect(formatLadderDetails(decisions)).toContain('HAVANA: white — у цвета нет банного в наличии: «полотенце банное»');
    // остатки не получены — прежнее правило
    expect(planLadderBids([w, grey, pink].map((row) => ({ ...row, skus: null }))).filter((row) => row.role === 'top').map((row) => row.keyword.skuGroupId)).toEqual(['white']);
  });

  it('тест потолка: цвет держим в топ-10 до своего потолка, пока ДРР ≤ порога теста; после срока — обычный потолок', () => {
    const blue = { ...kw('blue', 'sochiq', 16_500, 30_000), campaignId: '305122' };
    const test = { campaignId: '305122', skuGroupId: 'blue', query: 'sochiq', cap: 35_000, maxDrr: 8, until: '2026-11-03' };
    expect(planLadderBids([blue])[0]).toMatchObject({ role: 'other', action: null }); // потолок «узбекских основных» 25 000
    expect(planLadderBids([blue], undefined, new Set(), new Set(), {}, [test])[0]).toMatchObject({ role: 'top', action: { kind: 'RAISE', newCpm: 31_000 } });
    const costly = { ...blue, cpm: 31_000, stats7: { impressions: 2000, clicks: 60, sold: 4, revenue: 380_000, spend: 34_000, position: null } }; // ДРР 8,9 %
    expect(planLadderBids([costly], undefined, new Set(), new Set(), {}, [test])[0]).toMatchObject({ role: 'other', blocked: 'ДРР 8.9 % > 8 %', action: { kind: 'LOWER', newCpm: 29_500 } });
    // Срок теста — from…until включительно. 04.11: голубой j471 на «полотенце банное» до 65 000 неделю — топ-10 голубого дороже потолка банных 60 000
    const tests = [test, { campaignId: '305122', skuGroupId: '5374111', query: 'полотенце банное', cap: 65_000, maxDrr: 8, from: '2026-11-04', until: '2026-11-11' }];
    expect(activeCapTests('2026-11-03', tests).map((row) => row.query)).toEqual(['sochiq']);
    expect(activeCapTests('2026-11-04', tests)).toEqual([tests[1]]);
    const sky = { ...kw('5374111', 'полотенце банное', 9_500, 61_000), campaignId: '305122' };
    expect(planLadderBids([sky])[0]).toMatchObject({ role: 'other', action: null });
    expect(planLadderBids([sky], undefined, new Set(), new Set(), {}, activeCapTests('2026-11-04', tests))[0]).toMatchObject({ role: 'top', action: { kind: 'RAISE', newCpm: 63_000 } });
    expect(activeCapTests('2026-11-12', tests)).toEqual([]);
  });

  it('тест потолка 09.12.2026: белый J403 в топ-10 банных фраз до 31.12, ДРР запроса его не снимает, свой ДРР > 15 % — снимает', () => {
    const stats = (sold: number, revenue: number, spend: number) => ({ impressions: 3000, clicks: 40, sold, revenue, spend, position: null });
    const j = (group: string, cpm: number, top10: number, st: ReturnType<typeof stats>) => ({ ...kw(group, 'полотенце банное', cpm, top10), campaignId: '305324', stats7: st });
    const white = j('5326345', 9_500, 54_000, stats(0, 0, 8_000));
    const grey = j('5326346', 30_000, 50_000, stats(1, 139_000, 30_000)); // ДРР запроса 38 000 / 139 000 = 27 % > 6 %
    const tests = activeCapTests('2026-12-09', EX.capTests).filter((row) => row.campaignId === '305324');
    expect(tests.map((row) => row.query)).toContain('полотенце банное');
    expect(planLadderBids([white, grey]).find((row) => row.keyword.skuGroupId === '5326345')).toMatchObject({ role: 'other' });
    const plan = planLadderBids([white, grey], undefined, new Set(), new Set(), {}, tests);
    expect(plan.find((row) => row.keyword.skuGroupId === '5326345')).toMatchObject({ role: 'top', blocked: null, action: { kind: 'RAISE', newCpm: 56_000 } });
    // свой ДРР белого 36 000 / 119 000 = 30 % > 15 % — ниже топ-10
    const costly = j('5326345', 56_000, 54_000, stats(1, 119_000, 36_000));
    expect(planLadderBids([costly, grey], undefined, new Set(), new Set(), {}, tests).find((row) => row.keyword.skuGroupId === '5326345')).toMatchObject({ role: 'other', blocked: 'ДРР 30.3 % > 15 %' });
    expect(activeCapTests('2027-01-01', EX.capTests).filter((row) => row.campaignId === '305324')).toEqual([]);
  });

  it('кампания «держим в топ-10»: оба цвета в топе по любой фразе до общего потолка ставки', () => {
    const pink = { ...kw('pink', 'полотенце для рук', 15_000, 41_546), campaignId: '337334' };
    const blue = { ...kw('blue', 'полотенце для рук', 15_000, 45_000), campaignId: '337334' };
    expect(planLadderBids([pink, blue], undefined, new Set(), new Set(), {}).map((row) => row.role)).toEqual(['other', 'other']); // потолок «остальных» 20 000
    const held = planLadderBids([pink, blue], undefined, new Set(), new Set(), { '337334': 2 });
    expect(held.map((row) => [row.keyword.skuGroupId, row.role, row.action?.newCpm])).toEqual([['pink', 'top', 43_000], ['blue', 'top', 46_500]]);
  });

  it('льгота запуска новинки: ДРР не проверяется до конца срока', () => {
    const st = { impressions: 1000, clicks: 30, sold: 0, revenue: 0, spend: 60_000, position: null };
    const fresh = { ...kw('a', 'полотенце банное', 48_000, 45_760), campaignId: '337334', stats7: st };
    expect(planLadderBids([fresh], undefined, new Set(), new Set(['337334']))[0]).toMatchObject({ role: 'top', blocked: null });
    expect(planLadderBids([fresh])[0]).toMatchObject({ role: 'other' });
    expect([...launchCampaigns('2026-10-20', { '337334': '2026-11-01' })]).toEqual(['337334']);
    expect([...launchCampaigns('2026-11-02', { '337334': '2026-11-01' })]).toEqual([]);
  });

  it('узкие ключи товара: один цвет в топ-10 до потолка карточки, свой ДРР, стоп после 25 000 без продаж', () => {
    expect(narrowClass('332097', 'Полотенце  100х150', EX.narrow)).toMatchObject({ name: 'узкие ключи товара', cap: 45_000, colors: 1, maxDrr: 9, noSaleSpend: 25_000 });
    expect(narrowClass('286528', 'sochiq', EX.narrow)).toBeNull();
    expect(narrowClass('286528', 'полотенце 100х150', EX.narrow)).toBeNull(); // узкие ключи — свои у каждой кампании
    expect(narrowClass('337334', 'ona bola sochiqlar', EX.narrow)).toMatchObject({ cap: 60_000, maxDrr: 12 });
    expect(narrowClass('337334', "qo'l sochiq", EX.narrow)).toBeNull(); // 24.11.2026: остановлена — показы без корзин
    expect(narrowClass('305326', 'плед маленький', EX.narrow)).toMatchObject({ cap: 30_000, maxDrr: 9 }); // 24.11.2026: из запросов покупателей YD
    const sauna = (g: string, query: string, cpm: number, top10: number | null) => ({ ...kw(g, query, cpm, top10), campaignId: '332097' });
    // Топ-10 «полотенце 100х150» 17 893 (лестница 04.11): один цвет поднимаем, второй не трогаем (в классе «наборы, сауна» было бы два).
    const plan = planLadderBids([sauna('a', 'полотенце 100х150', 9_500, 17_893), sauna('b', 'полотенце 100х150', 9_500, 19_000)]);
    expect(plan.map((row) => [row.keyword.skuGroupId, row.role, row.action?.newCpm ?? null])).toEqual([['a', 'top', 18_500], ['b', 'other', null]]);
    // «полотенце банное большое» — топ-10 66 208 дороже потолка сауны 45 000: не в топе.
    expect(planLadderBids([sauna('a', 'полотенце банное большое', 9_500, 66_208)])[0]).toMatchObject({ role: 'other', action: null });
    // 26 000 за 7 дней без продаж — ставка на минимум (у общих классов порог 50 000).
    const dry = { impressions: 900, clicks: 12, sold: 0, revenue: 0, spend: 26_000, position: null };
    expect(planLadderBids([{ ...sauna('a', 'sauna sochiq', 20_000, 14_201), stats7: dry }])[0]).toMatchObject({ role: 'other', action: { kind: 'LOWER', newCpm: 9_500 } });
    expect(planLadderBids([{ ...sauna('a', 'полотенце банное', 20_000, 14_201), stats7: dry }])[0]).toMatchObject({ role: 'top', action: { newCpm: 15_000 } }); // общий класс: 26 000 без продаж ещё не повод
    // Свой потолок ДРР карточки: HAVANA 9 % — при ДРР 10 % узкая фраза не в топе.
    const havana = { ...kw('k', 'полотенце банное мужское', 9_500, 12_230), stats7: { impressions: 2_000, clicks: 40, sold: 3, revenue: 400_000, spend: 40_000, position: null } };
    expect(planLadderBids([havana])[0]).toMatchObject({ role: 'other', blocked: 'ДРР 10.0 % > 9 %' });
  });

  it('сводка кампании: ДРР и предупреждение о бюджете одной строкой', () => {
    expect(formatCampaignSummary({ name: 'Сауна 100×150', spend7: 140_000, revenue7: 1_000_000, sold7: 6, weekSpend: 120_000, weeklyBudget: 150_000, daysPassed: 3 }).replace(/ /g, ' '))
      .toBe('Сауна 100×150 — 140 тыс., 6 прод., ДРР 14,0 % · ⚠ бюджет 150 тыс. кончится до воскресенья');
    expect(formatCampaignSummary({ name: 'Плед', spend7: 836, revenue7: 0, sold7: 0, weekSpend: 0, weeklyBudget: 150_000, daysPassed: 0 })).toBe('Плед — 836 сум, 0 прод., продаж с рекламы нет');
    // понедельник: за неделю данных ещё нет — темп не считаем
    expect(formatCampaignSummary({ name: 'J471', spend7: 159_000, revenue7: 4_748_000, sold7: 52, weekSpend: 0, weeklyBudget: 250_000, daysPassed: 0 })).toBe('J471 — 159 тыс., 52 прод., ДРР 3,3 %');
    expect(formatCampaignSummary({ name: 'J403', spend7: 0, revenue7: 0, sold7: 0, weekSpend: 160_000, weeklyBudget: 150_000, daysPassed: 5 })).toContain('бюджет кончился');
  });

  it('отчёт в Telegram короткий: итог, кампании по расходу, одна строка лестницы, только то, что требует действий', () => {
    expect(colourTitle([{ title: 'БЕЛЫЙ-Банный' }])).toBe('белый');
    expect(colourTitle([{ title: 'НГОЛУБ-сауна' }])).toBe('нголуб');
    expect(colourTitle([{ title: 'БЕЛЫЙ' }])).toBe('белый');
    expect(colourTitle([])).toBeNull();
    const campaigns = [
      { name: 'J471', spend7: 159_194, revenue7: 4_748_000, sold7: 52, weekSpend: 0, weeklyBudget: 250_000, daysPassed: 0 },
      { name: 'HAVANA', spend7: 171_283, revenue7: 3_545_000, sold7: 45, weekSpend: 0, weeklyBudget: 250_000, daysPassed: 0 },
    ];
    const rows = [kw('khaki', 'полотенце банное', 55_000, 45_760), kw('white', 'полотенце банное', 51_000, 54_576)];
    const report = formatLadderReport(planLadderBids(rows), { apply: true, campaigns, edits: { count: 274, hours: 24 } });
    expect(report.replace(/ /g, ' ').split('\n')).toEqual([
      '📶 Реклама «Буст в ТОП» за 7 дней: 330 тыс., продаж 97, ДРР 4,0 %',
      'HAVANA — 171 тыс., 45 прод., ДРР 4,8 %',
      'J471 — 159 тыс., 52 прод., ДРР 3,4 %',
      '',
      'Лестница: в топ-10 1 из 1 пар «цвет + запрос»; правок за сутки: 274.',
    ]);
    expect(formatLadderReport([], { apply: false })).toContain('Режим предложений');
    expect(formatLadderReport([], { apply: true, failed: 2, notes: ['кампания Плед не активна — пропущена'] })).toContain('⚠ Не прошло правок: 2\n⚠ кампания Плед не активна — пропущена');
  });

  it('мало остатка (меньше 5 шт нужного размера): цвет не боевой и на минимуме; 5 шт и больше — как раньше', () => {
    const skus = [{ title: 'РОЗОВ-лицевой', quantity: 4 }, { title: 'РОЗОВ-банный', quantity: 9 }, { title: 'РОЗОВ-комплек', quantity: 3 }];
    expect(colourStockBlock('полотенце для лица', skus, 5)).toBe('у цвета лицевого осталось 4 шт');
    expect(colourStockBlock('полотенце банное', skus, 5)).toBeNull();
    expect(colourStockBlock('набор полотенец', skus, 5)).toBe('у цвета наборов осталось 3 шт');
    expect(colourStockBlock('полотенце', [{ title: 'БЕЛЫЙ', quantity: 3 }], 5)).toBe('у цвета осталось 3 шт');
    expect(colourStockBlock('полотенце для лица', skus)).toBeNull(); // без порога — прежнее правило «только ноль»
    const pink = { ...kw('pink', 'полотенце для лица', 30_000, 20_000), skus };
    const blue = { ...kw('blue', 'полотенце для лица', 15_000, 25_000), skus: [{ title: 'ГОЛУБ-лицевой', quantity: 14 }] };
    const decisions = planLadderBids([pink, blue]);
    expect(decisions.map((row) => [row.keyword.skuGroupId, row.role, row.action?.newCpm ?? null])).toEqual([['pink', 'other', 9_500], ['blue', 'top', 26_000]]);
    expect(formatLadderReport(decisions, { apply: true, titles: new Map([['pink', 'розовый']]) })).toContain('⚠ Нет или меньше 5 шт, реклама на минимуме: HAVANA: розовый (лицевое 4 шт)');
  });

  it('акцент: Сердечки, сауна и 100×150 у J471/J403 — потолок ДРР 15 % до 03.12, остальное по-старому', () => {
    const focus = activeFocus('2026-11-16', EX.focus); // после теста Сердечек 13–15.11
    expect(focus).toHaveLength(6); // + халат 19.12 (до 31.12)
    expect(activeFocus('2026-11-13', EX.focus)).toHaveLength(7);
    expect(activeFocus('2026-12-04', EX.focus)).toHaveLength(3); // новый плед, сауна и общие фразы халата — до 31.12
    expect(activeFocus('2026-12-22', EX.focus)).toHaveLength(3);
    expect(activeFocus('2027-01-01', EX.focus)).toHaveLength(0);
    expect(focusDrr('337334', 'полотенце для лица', focus, EX.narrow)).toBe(20); // Сердечки с 12.11.2026 — 20 %, ставка до 45 000; с 24.11 топ-10 вместо топ-5
    expect(focusFor('337334', 'полотенце для лица', focus, EX.narrow)).toEqual({ maxDrr: 20, position: null, cap: 45_000, reach: null, colors: null });
    expect(focusFor('332097', 'большое полотенце', focus, EX.narrow)).toEqual({ maxDrr: 15, position: null, cap: null, reach: null, colors: null });
    expect(focusDrr('332097', 'большое полотенце', focus, EX.narrow)).toBe(15);
    expect(focusDrr('305122', 'полотенце для сауны', focus, EX.narrow)).toBe(15);
    expect(focusDrr('305122', 'полотенце банное', focus, EX.narrow)).toBeNull();
    expect(focusDrr('286528', 'полотенце для сауны', focus, EX.narrow)).toBeNull(); // у HAVANA нет 100×150
    expect(EX.focus.filter((row) => row.until === '2026-12-03')).toHaveLength(3);
    // Сердечки, узкая фраза: свой потолок 12 %, ДРР 13,3 % — без акцента не в топе, с акцентом в топе.
    const hearts = { ...kw('pink', 'детское полотенце', 9_500, 12_000), campaignId: '337334', stats7: { impressions: 2_000, clicks: 40, sold: 3, revenue: 300_000, spend: 40_000, position: null } };
    expect(planLadderBids([hearts])[0]).toMatchObject({ role: 'other', blocked: 'ДРР 13.3 % > 12 %' });
    // С акцентом ДРР в пределах 20 %, ставка — за топ-10 (12 000 + 3 % → 12 500).
    const withFocus = planLadderBids([hearts], undefined, undefined, undefined, undefined, [], undefined, focus)[0];
    expect(withFocus).toMatchObject({ role: 'top', blocked: null, action: { newCpm: 12_500 } });
    expect(withFocus.action?.reason).toContain('лестница: топ-10');
    // Узкие фразы Сердечек (24.11.2026): потолок 60 000 — «sochiqlar yuz uchun» с топ-10 57 600 в топе, дороже 60 000 — нет.
    const rare = (top10: number) => ({ ...kw('blue', 'sochiqlar yuz uchun', 20_000, top10), campaignId: '337334' });
    expect(planLadderBids([rare(57_600)], undefined, undefined, undefined, undefined, [], undefined, focus)[0]).toMatchObject({ role: 'top', action: { kind: 'RAISE', newCpm: 59_500 } });
    expect(planLadderBids([rare(61_000)], undefined, undefined, undefined, undefined, [], undefined, focus)[0]).toMatchObject({ role: 'other' });
    // Широкая фраза Сердечек («остальные», 20 000): с акцентом топ-10 до 45 000 — «sochiq yuz va hammom» 44 600 в топе.
    const broad = (top10: number) => ({ ...kw('blue', 'sochiq yuz va hammom', 37_500, top10), campaignId: '337334' });
    expect(planLadderBids([broad(44_600)])[0]).toMatchObject({ role: 'other' });
    expect(planLadderBids([broad(44_600)], undefined, undefined, undefined, undefined, [], undefined, focus)[0]).toMatchObject({ role: 'top', action: { kind: 'RAISE', newCpm: 46_000 } });
    expect(planLadderBids([broad(46_000)], undefined, undefined, undefined, undefined, [], undefined, focus)[0]).toMatchObject({ role: 'other' });
    // У остальных кампаний место прежнее — топ-10.
    const sauna = { ...kw('a', 'большое полотенце', 9_500, 20_000), campaignId: '332097' };
    expect(planLadderBids([sauna], undefined, undefined, undefined, undefined, [], undefined, focus)[0].action?.newCpm).toBe(21_000); // 20 000 + 3 % → 21 000
  });

  it('уступка: с 04.12 до 31.12 фразы про 100×150 у J471 и J403 — на минимуме, место отдано сауне', () => {
    expect(activeYield('2026-12-03', EX.yields)).toEqual([]);
    expect(activeYield('2026-12-04', EX.yields).map((row) => row.campaignId)).toEqual(['305122', '305324']);
    expect(activeYield('2027-01-01', EX.yields)).toEqual([]);
    const yields = activeYield('2026-12-04', EX.yields);
    const j471 = { ...kw('grey', 'полотенце 100х150', 30_000, 25_000), campaignId: '305122' };
    // Без уступки — обычный топ-10; с уступкой — минимум даже в паузе после правки.
    expect(planLadderBids([j471])[0]).toMatchObject({ role: 'top' });
    const given = planLadderBids([j471], undefined, new Set([ladderKey(j471)]), undefined, undefined, [], undefined, [], yields)[0];
    expect(given).toMatchObject({ role: 'other', action: { kind: 'LOWER', newCpm: 9_500 } });
    expect(given.action?.reason).toBe('лестница: запрос отдан сауне до 2026-12-31 — ставка на минимум');
    // Уже на минимуме — правки нет; обычные фразы J403 уступка не трогает; сауна по тем же фразам держит топ-10.
    expect(planLadderBids([{ ...j471, cpm: 9_500 }], undefined, undefined, undefined, undefined, [], undefined, [], yields)[0]).toMatchObject({ role: 'other', action: null });
    const j403bath = { ...kw('white', 'полотенце банное', 20_000, 25_000), campaignId: '305324' };
    expect(planLadderBids([j403bath], undefined, undefined, undefined, undefined, [], undefined, [], yields)[0]).toMatchObject({ role: 'top' });
    const sauna = { ...kw('a', 'полотенце 100х150', 9_500, 20_000), campaignId: '332097' };
    expect(planLadderBids([sauna], undefined, undefined, undefined, undefined, [], undefined, activeFocus('2026-12-04', EX.focus), yields)[0]).toMatchObject({ role: 'top', action: { kind: 'RAISE', newCpm: 21_000 } });
  });

  it('органика: карточка в топ-10 без рекламы — её цвета по этому запросу на минимум (снимок 14.12, неделя)', () => {
    expect(activeYield('2026-12-16', EX.yields)).toHaveLength(EX.yields.length); // две уступки и органика: с 16.12 — и три запроса нового пледа
    expect(activeYield('2026-12-24', EX.yields).map((row) => row.campaignId)).toEqual(['305122', '305324']);
    const yields = activeYield('2026-12-14', EX.yields);
    // HAVANA «sochiq yuz va hammom»: 7-я органикой, рекламой крутились ещё 4 цвета.
    const chrome = { ...kw('5856537', 'Sochiq yuz va  hammom', 22_000, 18_000), campaignId: '286528' };
    const milk = { ...kw('5856538', 'sochiq yuz va hammom', 19_000, 18_500), campaignId: '286528' };
    const plan = planLadderBids([chrome, milk], undefined, new Set([ladderKey(chrome)]), undefined, undefined, [], undefined, [], yields);
    expect(plan.map((row) => [row.keyword.skuGroupId, row.role, row.action?.newCpm ?? null])).toEqual([['5856537', 'other', 9_500], ['5856538', 'other', 9_500]]);
    expect(plan[0].action?.reason).toBe('лестница: запрос отдан органике (карточка 7-я без рекламы, 14.12) до 2026-12-21 — ставка на минимум');
    // В подробностях такой запрос не числится «топ-10 дороже потолка».
    expect(plan[0].yielded).toBe('органике (карточка 7-я без рекламы, 14.12)');
    expect(formatLadderDetails(plan)).not.toContain('дороже потолка');
    // Лестницу таких фраз сервис не читает (меньше запросов к кабинету) — без неё ставка всё равно идёт на минимум.
    const blind = planLadderBids([{ ...chrome, ladder: null }, { ...milk, cpm: 9_500, ladder: null }], undefined, undefined, undefined, undefined, [], undefined, [], yields);
    expect(blind.map((row) => [row.role, row.action?.newCpm ?? null])).toEqual([['other', 9_500], ['other', null]]);
    expect(blind[0].action?.reason).toBe(plan[0].action?.reason);
    // Без лестницы и без уступки — по-прежнему «лестница не получена», ставку не трогаем.
    expect(planLadderBids([{ ...chrome, campaignId: '305122', ladder: null }], undefined, undefined, undefined, undefined, [], undefined, [], yields)[0]).toMatchObject({ role: 'no-ladder', action: null });
    // Тот же запрос у другой карточки (J471 там 19-я органикой) и похожий запрос HAVANA — без изменений.
    expect(planLadderBids([{ ...chrome, campaignId: '305122' }], undefined, undefined, undefined, undefined, [], undefined, [], yields)[0]).toMatchObject({ role: 'top' });
    expect(planLadderBids([{ ...chrome, query: 'sochiq yuz va hammom uchun' }], undefined, undefined, undefined, undefined, [], undefined, [], yields)[0]).toMatchObject({ role: 'top' });
  });

  it('новинки 16.12.2026: халат и кухонное — топ-10 до 70 000, льгота по ДРР до 30.12', () => {
    expect(launchCampaigns('2026-12-30', EX.launch).has('357288')).toBe(true);
    expect(launchCampaigns('2026-12-31', EX.launch).has('357288')).toBe(false);
    expect(launchCampaigns('2026-12-30', EX.launch).has('357289')).toBe(true);
    expect(launchCampaigns('2026-12-31', EX.launch).has('357289')).toBe(false);
    const robe = (top10: number) => ({ ...kw('6924490', 'банный халат', 25_000, top10), campaignId: '357288' });
    expect(planLadderBids([robe(40_000)])[0]).toMatchObject({ role: 'top' });
    expect(planLadderBids([robe(57_000)])[0]).toMatchObject({ role: 'top', action: { newCpm: 59_000 } });
    expect(planLadderBids([robe(80_000)])[0]).toMatchObject({ role: 'other' });
    const kitchen = (top10: number) => ({ ...kw('6926638', 'полотенце для кухни', 9_500, top10), campaignId: '357289' });
    expect(planLadderBids([kitchen(42_000)])[0]).toMatchObject({ role: 'top', action: { newCpm: 43_500 } });
    expect(planLadderBids([kitchen(80_000)])[0]).toMatchObject({ role: 'other', action: null });
    // «бани»/«банный» в запросе халата — не размер полотенца: у SKU «HALAT-СИНИЙ-56» размера полотенца нет, остаток считается весь.
    expect(colourStockBlock('bani xalat', [{ title: 'FAYYOZ-HALAT-ПУДР-54', quantity: 5 }, { title: 'FAYYOZ-HALAT-ПУДР-56', quantity: 4 }], 5)).toBeNull();
  });

  it('халат 19.12: общие фразы держат в топ-10 и белый, и тёмно-синий до 31.12; остальные фразы — один цвет', () => {
    const focus = activeFocus('2026-12-19', EX.focus);
    const robe = (g: string, query: string, top10: number) => ({ ...kw(g, query, 20_000, top10), campaignId: '357288' });
    const general = planLadderBids([robe('6924486', 'банный халат', 40_000), robe('6924490', 'банный халат', 42_000)], undefined, undefined, launchCampaigns('2026-12-19', EX.launch), undefined, [], undefined, focus);
    expect(general.map((row) => row.role)).toEqual(['top', 'top']);
    // Без акцента второй цвет не продаёт — ниже топа (правило 05.12).
    expect(planLadderBids([robe('6924486', 'банный халат', 40_000), robe('6924490', 'банный халат', 42_000)], undefined, undefined, launchCampaigns('2026-12-19', EX.launch)).map((row) => row.role)).toEqual(['top', 'other']);
    // Мужская фраза не в списке — по-прежнему один цвет.
    expect(planLadderBids([robe('6924490', 'халат мужской', 40_000), robe('6960083', 'халат мужской', 42_000)], undefined, undefined, launchCampaigns('2026-12-19', EX.launch), undefined, [], undefined, focus).map((row) => row.role)).toEqual(['top', 'other']);
    expect(activeFocus('2027-01-01', EX.focus).some((row) => row.campaignId === '357288')).toBe(false);
  });

  it('19.12.2026 без поставок до Нового года: серое лицевое J471 и новогодние запросы комплектов HAVANA держим в топ-10 до 31.12', () => {
    const tests = activeCapTests('2026-12-20', EX.capTests);
    expect(tests.filter((row) => row.campaignId === '305122' && row.skuGroupId === '5374108').map((row) => row.query)).toEqual(['полотенце для лица', 'sochiq']);
    expect(tests.some((row) => row.skuGroupId === '5856539' && row.query === 'yangi yil sochiqlari')).toBe(true);
    expect(activeCapTests('2027-01-01', EX.capTests).some((row) => row.skuGroupId === '5374108' || row.skuGroupId === '5856539')).toBe(false);
    expect(activeCapTests('2026-12-18', EX.capTests).some((row) => row.skuGroupId === '5374108' || row.skuGroupId === '5856539')).toBe(false);
    // Серый — второй цвет на фразе, но тест держит его в топ-10, пока его собственный ДРР ≤ 15 %.
    const face = (g: string) => ({ ...kw(g, 'полотенце для лица', 20_000, 30_000), campaignId: '305122' });
    expect(planLadderBids([face('5374111'), face('5374108')], undefined, undefined, undefined, undefined, tests).map((row) => [row.keyword.skuGroupId, row.role])).toEqual([['5374111', 'top'], ['5374108', 'top']]);
    // Новые фразы халата — узкие ключи карточки (потолок 70 000), а не «остальные» с 20 000.
    const robe = { ...kw('6924486', 'халат в подарок', 20_000, 45_000), campaignId: '357288' };
    expect(planLadderBids([robe])[0]).toMatchObject({ role: 'top' });
  });

  it('новый плед 350238 после поставки 16.12: режим до Нового года, запросы с топ-10 органики — без рекламы', () => {
    expect(activeFocus('2026-12-31', EX.focus).some((row) => row.campaignId === '350238')).toBe(true);
    expect(activeFocus('2027-01-01', EX.focus).some((row) => row.campaignId === '350238')).toBe(false);
    const yields = (day: string) => activeYield(day, EX.yields).filter((row) => row.campaignId === '350238');
    expect(yields('2026-12-15')).toHaveLength(0);
    expect(yields('2026-12-16').some((row) => row.query.test('плед на диван'))).toBe(true);
    expect(yields('2026-12-16').some((row) => row.query.test('плед'))).toBe(false); // «плед» — 12-я, реклама нужна
    expect(yields('2026-12-24')).toHaveLength(0);
  });

  it('новый плед 3624242: до 70 000 и ДРР 20 % с 16.12, неделю без стопа по ДРР; второй цвет — только если сам продаёт', () => {
    expect(launchCampaigns('2026-11-30', EX.launch).has('350238')).toBe(true);
    expect(launchCampaigns('2026-12-01', EX.launch).has('350238')).toBe(false);
    const focus = activeFocus('2026-11-23', EX.focus);
    expect(focusFor('350238', 'плед', focus, EX.narrow)).toEqual({ maxDrr: 20, position: null, cap: 70_000, reach: null, colors: 2 });
    const plaid = (g: string, cpm: number, top10: number) => ({ ...kw(g, 'плед', cpm, top10), campaignId: '350238' });
    // «плед» — класс «остальные» (20 000, один цвет): без акцента оба ниже топа, с акцентом первый в топ-10 (40 000 + 3 % → 41 500).
    expect(planLadderBids([plaid('green', 30_000, 40_000), plaid('pink', 30_000, 40_000)]).map((row) => row.role)).toEqual(['other', 'other']);
    const plan = planLadderBids([plaid('green', 30_000, 40_000), plaid('pink', 30_000, 40_000)], undefined, undefined, launchCampaigns('2026-11-23', EX.launch), undefined, [], undefined, focus);
    expect(plan.map((row) => [row.role, row.action?.newCpm ?? null])).toEqual([['top', 41_500], ['other', null]]);
    // 23.11–04.12 второй цвет пледа потратил 292 тыс. на 2 продажи. Продающий цвет идёт первым, непродающий — ниже топа.
    const sells = { impressions: 900, clicks: 20, sold: 2, revenue: 300_000, spend: 20_000, position: null };
    expect(planLadderBids([plaid('green', 30_000, 40_000), { ...plaid('pink', 30_000, 40_000), stats7: sells }], undefined, undefined, undefined, undefined, [], undefined, focus).map((row) => [row.keyword.skuGroupId, row.role])).toEqual([['pink', 'top'], ['green', 'other']]);
    // Продают оба — оба в топ-10 (акцент пледа — два цвета).
    expect(planLadderBids([{ ...plaid('green', 30_000, 40_000), stats7: sells }, { ...plaid('pink', 30_000, 40_000), stats7: sells }], undefined, undefined, undefined, undefined, [], undefined, focus).map((row) => row.role)).toEqual(['top', 'top']);
    // Потолок 70 000 (05–16.12 был 45 000): топ-10 за 43 000 и за 60 700 берём, за 80 000 — нет.
    expect(planLadderBids([plaid('green', 20_000, 43_000)], undefined, undefined, undefined, undefined, [], undefined, focus)[0]).toMatchObject({ role: 'top', action: { newCpm: 44_500 } });
    expect(planLadderBids([plaid('green', 30_000, 60_700)], undefined, undefined, undefined, undefined, [], undefined, focus)[0]).toMatchObject({ role: 'top', action: { newCpm: 63_000 } });
    expect(planLadderBids([plaid('green', 30_000, 80_000)], undefined, undefined, undefined, undefined, [], undefined, focus)[0]).toMatchObject({ role: 'other', action: null });
  });

  it('тест Сердечек 13–15.11: широкие фразы за 80 % охвата до 70 000, узкие — по акценту, ДРР не стопит', () => {
    const test = activeFocus('2026-11-13', EX.focus);
    expect(focusFor('337334', 'полотенце для лица', test, EX.narrow)).toEqual({ maxDrr: 20, position: null, cap: 70_000, reach: 80, colors: null });
    expect(focusFor('337334', 'детское полотенце', test, EX.narrow)).toEqual({ maxDrr: 20, position: null, cap: 45_000, reach: null, colors: null }); // узкая фраза
    // ступени: 100 % 34 500, 90 % 33 000, 80 % 31 500, 70 % 30 000 → за 80 % = 31 500 + 3 % → 32 500
    const face = { ...kw('mint', 'полотенце для лица', 9_500, 30_000), campaignId: '337334' };
    const d = planLadderBids([face], undefined, undefined, undefined, undefined, [], undefined, test)[0];
    expect(d).toMatchObject({ role: 'top', action: { kind: 'RAISE', newCpm: 32_500 } });
    expect(d.action?.reason).toContain('лестница: охват 80 %');
    // 80 % стоит 52 500 — выше потолка класса «лицевые» 40 000, но в пределах теста 70 000
    const pricey = { ...kw('mint', 'полотенце для лица', 9_500, 50_000), campaignId: '337334' };
    expect(planLadderBids([pricey], undefined, undefined, undefined, undefined, [], undefined, test)[0]).toMatchObject({ role: 'top', action: { newCpm: 54_500 } });
    expect(planLadderBids([pricey], undefined, undefined, undefined, undefined, [], undefined, activeFocus('2026-11-16', EX.focus))[0]).toMatchObject({ role: 'other', action: null });
    // на время теста ДРР Сердечек не проверяется
    expect(launchCampaigns('2026-11-15', EX.launch).has('337334')).toBe(true);
    expect(launchCampaigns('2026-11-16', EX.launch).has('337334')).toBe(false);
  });

  it('ставка не выше потолка 70 000 и не ниже минимума', () => {
    const [cheap] = planLadderBids([kw('a', 'набор полотенец', 9_500, 9_000)]);
    expect(cheap.target).toBe(9_500);
    expect(cheap.action).toBeNull();
    expect(actions([kw('a', 'полотенце банное', 40_000, 69_000), kw('b', 'полотенце банное', 9_500, 58_000)])).toEqual([['b', 'RAISE', 60_000]]);
    // наборы: потолок класса = общий потолок ставки 70 000
    expect(actions([kw('a', 'набор полотенец', 9_500, 69_000)])).toEqual([['a', 'RAISE', 70_000]]);
  });

  it('топ-10 дороже потолка: к потолку не поднимаем и цвет не боевой (Сердечки 31.10–02.11: 70 000 за 13-е место)', () => {
    const dear = planLadderBids([kw('a', 'набор полотенец', 40_000, 80_000)])[0];
    expect(dear).toMatchObject({ role: 'other', action: null });
    const held = planLadderBids([{ ...kw('p', 'полотенце для рук', 33_500, 131_064), campaignId: '337334' }], undefined, new Set(), new Set(), { '337334': 2 })[0];
    expect(held).toMatchObject({ role: 'other', action: null });
    // чуть дешевле потолка — по-прежнему боевой
    expect(planLadderBids([kw('a', 'набор полотенец', 40_000, 67_000)])[0]).toMatchObject({ role: 'top', action: { newCpm: 69_500 } });
  });
});
