# Реклама: решения владельца по датам

Новые сверху. Перенесено из `CLAUDE.md` 21.12.2026 без изменений текста; запись 19.12 раньше была вставлена внутрь
записи 16.12 — здесь они разведены по своим датам. Как устроены роботы — [`ads.md`](ads.md).

**Как записывать новое решение:** запись в плане `apps/api/src/common/ad-ladder-plan.ts` с комментарием (кто, когда,
почему) и одна запись здесь, сверху: дата, что решили, слова владельца, файл посева, до какого дня. Если поменялось
правило, а не только план, — ещё `ads.md` и проверка в `apps/api/src/common/__tests__/ad-ladder.spec.ts`.

## 22.12.2026 — халат: шесть общих запросов, по которым стоит FORRIS

Owner 22.12.2026 sent SellerPro «Ключи конкурента» (`sellerpro.uz/keywords/rivals?product=<id>`, a daily crawl of the top-50, an observation and not the rival's campaign settings) and said «Да, добавь». Over 14 days the rival robe FORRIS 1272125 held 12 queries (11 by ads), ours 3726808 held 8; on the «банный» queries ours stands higher, but on the general ones it is absent from the top-50 («халат женский» — the largest query, «халат», «halat», «xalatlar») or sits at 37–39 («xalat», «halatlar»). `deploy/ads/seed-robe-general-2026-12-22.json`: «халат женский» to powder 6960083, the other five to dark-blue 6924490, one colour per query, start bid 15 000; all six are in the robe's narrow keys in `ad-ladder-plan.ts` (cap 70 000, ДРР ≤ 15 %, launch allowance until 30.12). «bambuk xalat» is not taken (not our product). Check 26.12: impressions of the card (was 1–3.2 k a day) and the ДРР of the new phrases.

## 21.12.2026 (вечер) — HAVANA: три цвета с большим остатком; органика пересняна до 28.12

Owner 21.12.2026 evening: «цвета, которые по органике сами в топе, пускай остаются, а тех, которых много в стоке, можно рекламировать — не обязательно два цвета, можно и больше». White 4038332 (a few units left, its phrases already copied to pastel-coral) is suspended by `deploy/ads/seed-havana-white-off-2026-12-21.json`; the HAVANA focus in `ad-ladder-plan.ts` now holds three colours per phrase (chocolate, milk, pastel-coral; khaki stays at the minimum by the stock guard) until 31.12. The organic snapshot was retaken the same evening over the listed pairs plus the HAVANA review queries (≈ 100 queries): HAVANA kept 10 of 16 pairs and gained 2, J471 kept 21 of 24 and gained 6, J403 kept 5 of 11, Hearts 2 of 8 (6th → 22–25th on «sochiq» / «полотенце»), sauna 2, YD 1 — 50 pairs until 28.12. HAVANA's ads stood at the 20–48th place on most queries, in the top-10 of the page only on a few.

## 21.12.2026 — HAVANA: продажи упали из-за органики, реклама — шоколадному и пастельно-коралловому

HAVANA 21.12.2026 (owner: «почему упали продажи именно у этой карточки… начни рекламировать»): since 04.12, the day after promo #444 ended, the card's impressions fell from 15–23 k to 9–10 k a day and orders from ≈ 25 to 16, while its ads gave the same ≈ 2 k impressions and card CTR / cart rate did not drop — the loss is organic. The campaign was capped by its weekly budget (250 000, 240 000 spent at ДРР 3.1 %) and had ads only for chrome, white, khaki (10, 7, 3 units left) and milk; chocolate (56) and pastel-coral (37) had none. `deploy/ads/seed-havana-stock-2026-12-21.json` suspends chrome and copies its phrases to chocolate 5856539, copies white's face/bath/general phrases to pastel-coral 4038333 (start 15 000); a focus entry keeps two colours per phrase in the top-10 (`hold`) with ДРР ≤ 10 % until 31.12. After a chrome supply its phrases have to be cloned back.

## 19.12.2026 — до Нового года поставок нет: распродать остатки

Owner 19.12.2026: no supplies until New Year, «нужно постараться продать всё» — `seed-sellout-2026-12-19.json` + cap tests until 31.12: grey face J471 5374108 on the four face phrases (40 000, ДРР 15 %) and on the broad «полотенце» / «полотенца» / «sochiq» / «sochiqlar» (30 000, ДРР 12 % — the ad sells the whole colour, the search card shows the face price), HAVANA chocolate/milk sets on «yangi yil sochiqlari» / «yangi yil sochiq», robe «халат в подарок» (robe narrow keys), Hearts napkins: blue 6472965 held in the top-10 of «салфетка махровая» / «полотенце для рук» / «qo'l sochiq» / «qol sochiq» / «махровые полотенца для рук» (30 000, ДРР 20 %) — the phrases existed but stood at 24–68th place. Gift queries («подарочный набор полотенец», «полотенце в подарок», «sochiqlar sovg'a to'plami») were not added: our cards already hold the top-10 there by broad match, and their CTR is 1.5–3.7 % vs 5–5.7 % on ordinary set queries; «новогодний плед» stays a stop word of the plaid (0 carts).

## 16.12.2026 — плед после поставки; халат и кухонное полотенце в лестнице; цены 100×150

Done 16.12.2026 after the supply (`deploy/ads/seed-plaid-restock-2026-12-16.json`, then `…-2-…`): one colour per phrase — «плед…» dark-green 6738706, «покрывало…» grey 6738707; three phrases where the card stood in the organic top-10 went to `AD_LADDER_ORGANIC` until 23.12; the focus runs to 31.12, since the same day again with cap 70 000 and ДРР ≤ 20 % (owner about the green and grey 200×220, 24 units each: «их нужно рекламировать активно»).

The same day two campaigns were created through the cabinet form (the create API is unconfirmed) and added to the ladder: robe 357288 (product 3726808; dark-blue 6924490 — men's phrases, powder 6960083 — women's, white 6924486 — five general phrases since the evening of 16.12, `deploy/ads/seed-robe-white-2026-12-16.json`; owner 19.12.2026 «можно и там и там»: the five general phrases go back to dark-blue as well, `seed-robe-blue-general-2026-12-19.json`, and a focus entry with `hold: true` keeps both colours in the top-10 until 31.12 — `hold` lets the second colour stay without the «sells by itself» check) with `AD_LADDER_NARROW` cap 70 000 (45 000 for the first hours; owner: «нет, ставь и туда»), ДРР ≤ 15 % and a launch exemption until 30.12, and round kitchen towel 357289 (3728258; mint 6926638, grey 6926640) — first with cap 15 000 and no exemption (a cheap item, Uzum asks 42 000–67 000 for the broad «полотенце для кухни»), but the owner overruled it the same day («нет, пока ставь, пока наберём отзывы и заказы»): cap 70 000 and the same launch exemption until 30.12, spend capped by the weekly budget.

The same day 100×150 prices were cut (sauna and J403 159 000, J471 139 000) and 15 low-stock SKUs raised up to the promo limit until the supply.

## 14.12.2026 — органика: новый снимок выдачи

Retaken 14.12.2026 over 279 queries — this time every buyer query with impressions, carts or sales in 28 days (feed cube) plus the campaign phrases, by the owner's rule of that day («если мы и так по этому ключу в органике — не нужно его добавлять; если в органике ниже топ-10 — ключ нужно добавлять»): 58 of 66 pairs held, 8 fell out (HAVANA «полотенце махровое» 21st, «серое полотенце» 17th…), 4 new (J471 «полотенце для лица» 3rd, «sochiq yuz» 6th…) — 62 pairs until 21.12. A new pair enters from the 8th place up, an old one stays down to the 10th: four HAVANA pairs taken off ads at the 7–10th place slid to the 12–21st within the week, so the borderline 9th place of HAVANA on «полотенце» / «sochiq» / «sochiqlar» keeps its ads.

## 11.12.2026 — 100×150 отдано сауне: фразы J403/J471 остановлены; салфетки Сердечек

The minimum bid was not enough: on 11.12.2026 the uzum.uz snapshot still had J403 2nd–4th and J471 6th on «полотенце 100х150» (sauna 8th) — through their broad phrases «полотенце» / «полотенца» (Uzum matches broadly), and on the sauna phrases through their own ads; `deploy/ads/seed-sauna-napkins-2026-12-11.json` suspended the sauna/bath phrases of J403 and J471 and gave every ad of both campaigns the stop words сауна / sauna / бассейн / 100х150 / katta / большое — the owner reverted the stop words the same evening («это ты зря — может покупатель именно их и хочет купить»; `seed-unstop-100x150-2026-12-11.json` removed them and restored the foreign stop words dropped for the 58 limit), only the suspension stays (owner: «давай, но любую гипотезу нужно проверить» — check 18.12: sauna places and sales vs 10 a week on 04–10.12; J471 100×150 7, J403 0). After 31.12 the suspended ads do not come back by themselves — decide then.

The same seed added Hearts napkin/hand/kitchen phrases (owner: «на салфетку рекламу»; the Hearts stop words qol / qo'l / salfetka / oshxona / кухонн… were removed, a 3-letter stop word is not recognised as the phrase's root by `sameStopRoot`) and «ona bola sochiq(lar)» to the HAVANA and J471 sets.

## 07.12.2026 — органика: новый снимок выдачи

Retaken 07.12.2026 over 175 Russian and Uzbek phrases (same GraphQL replay from the built-in browser): 48 of the 53 pairs held the top-10 without ads, 5 fell to 11–17th (their ads come back), 18 new — 66 pairs until 14.12; ads at the minimum bid still show at 2–19th on quiet queries, so they keep costing a little.

## 05.12.2026 — новый плед: реклама убавлена; узкие ключи расширены

Narrow keys were extended the same day from buyer queries with sales/carts (`deploy/ads/seed-narrow-2026-12-05.json`, 50 ads, two colours with stock per phrase).

Since 05.12.2026 (owner: «рекламу чуть-чуть убавляем»; 12 days cost 600 000 at ДРР 27 %, as much as the plaid earned before ads) the focus is cap 45 000 and ДРР ≤ 12 %, prices 200×220 159 000 / 180×200 149 000 (crossed-out 230 000), and `deploy/ads/seed-plaid-2026-12-05.json` added 37 stop words from buyer queries without carts and suspended the Latin «pled…» phrases (921 impressions, 0 carts in 28 days; «pakrival» sells and stays). Dark-green 6738706 sold out the same day, so `seed-plaid-cream-2026-12-05.json` suspended all its ads and copied pink 6738710's general phrases to cream 180×200 6738709 (9 units, slow); dark-blue 200×220 6738708 has 5 units and sells without ads. After a dark-green supply its phrases have to be cloned back from pink — the stock guard cannot revive suspended ads.

## 24.11.2026 — Сердечки держат топ-10; пледы

Since 24.11.2026 (owner: «во всех актуальных запросах — в топ-10, в неактуальных незачем») Hearts hold the **top-10**, not top-5 (a top-5 above the cap dropped the phrase out of the top-10 entirely); their narrow keys are the buyer queries with carts or sales over 60 days (feed cube) and have a cap of 60 000 (rare phrases — little spend even at a high bid); 10 queries with impressions but no carts (полотенце детское, bolalar sochiq, detskiy sochiq, qo'l sochiq, qol sochiqlar, полотенце для детей / для тела, банные полотенца, sochiq, полотенце махровое — 25 ads) were suspended in the cabinet and 8 phrases added (sochiqlar yuz uchun, ona bola sochiq(lar), sochiq yurakchali, полотенце жаккард).

Same day for the plaids: new plaid 350238 — «adyol» suspended (44 % of the first day's spend, 0 carts: buyers wanted blankets — adyollar, bolalar adyoli, qalin adyol) and its ads, which had no stop words, got 17 (детский/bolalar/chaqaloq, новогодний, adyollar, вязаный, шерсть, подогревом, пикника…); YD 305326 — the 7 summer phrases suspended until spring, 5 phrases from YD buyer queries with carts added to its narrow keys (плед маленький, плед для ресторана, тонкий плед, плед на одного, махровое покрывало). With `uniformDistribution` the new plaid's weekly 300 000 is ≈ 43 000 a day; on 24.11 it was spent by ~16:30 (`LIMIT_REACHED`).

## 23.11.2026 — новый плед 3624242

New plaid 3624242 (campaign 350238 «Плед 3624242 новинка», created 23.11.2026; owner: ads only for dark-green 200×220 6738706 and pink «сердечки» 180×200 6738710, no «Буст заказов»): focus cap 70 000 (60 000 until the evening of 23.11, when the top-10 of «плед покрывало», 978 impressions a day, cost 60 700), ДРР ≤ 20 % until 21.12 and `colors: 2` (a focus entry may raise the class's colour count — the two colours are different sizes, i.e. different buyers), launch exemption until 30.11; the weekly budget 300 000 caps spend.

## 13–15.11.2026 — тест Сердечек: широкие фразы на 80 % охвата

Test 13–15.11.2026 (owner 12.11: «ставки в широких запросах на 80 % охвата, попробуем 2–3 дня, рискуем 200–300 тысяч — ладно»): Hearts broad phrases bid for 80 % reach up to 70 000, narrow ones stay at top-5 / 45 000, and `AD_LADDER_LAUNCH_UNTIL['337334'] = '2026-11-15'` switches the ДРР guard off for the test; the weekly budget of the campaign (300 000) caps spend. After 15.11 Hearts fall back to top-5 / 45 000 / ДРР 20 % by themselves.

## 12.11.2026 — Сердечки: ДРР до 20 %, ставка до 45 000

Since 12.11.2026 Hearts run with ДРР ≤ 20 %, top-5 and bids up to 45 000 (owner: «просмотров гораздо меньше — лучше на рекламе переплатить и чуть выше в топ вывести»: 4-week CTR 15.8 %, the best in the shop, at ≈ 9 500 impressions a week vs 127 000 for HAVANA; 31.10–02.11 caps of 70 000 gave ДРР 53 %, hence 45 000 / 20 %). Hearts prices that day: face 45 000, bath 99 000, sets 149 000, napkins 59 000 (pink face 89 000 and set 219 000 while 3 left) — a deeper cut to minimum profit was rolled back the same hour; face went back to 49 000 the same evening.

## 07.11.2026 — разбор после стоп-слова «sochiqcha» (см. `ads.md` → «Стоп-слова»)

The same review: sauna phrases without the word «полотенце/sochiq» («sauna», «сауна», «для бани», «banya uchun») caught sauna suits, thermometers and soap — 482 impressions without a cart in two days, stopped and dropped from `AD_LADDER_NARROW`; the Hearts cut-back brought their ДРР 54 % → 6 %; the ladder's 150–290 edits a day are the same as before 04.11.

## 04.11.2026 — узкие ключи (см. `ads.md` → «Узкие ключи»); Сердечки урезаны

The plaid campaign 305326 is in `ladderCampaigns()` since then. The same day the Hearts launch exemption and their 22 cap tests up to 70 000 were removed (7-day ДРР 53 %). Phrases and stop words were seeded by `deploy/ads/seed-narrow-2026-11-04.json` (dead stop words with no ZoomSelling demand and no impressions removed; foreign queries seen in the feed — compressed towels, rolls, dryers, hooks, robes, car, kitchen, kids, microfibre forms — added); a seed that also edits stop words now gives its new phrases the edited list.

## До 04.11.2026

Решения 16.10 (лестница сама правит ставки), 17.10 (каждый час, следить за ДРР, сауна в лестнице), 18.10 (Сердечки),
27.10 (ДРР по запросу целиком, первые тесты потолков), 03.11 (остатки), 09.11 (акцент на Сердечках и 100×150, короткий
отчёт, мало остатка) описаны вместе с правилами в [`ads.md`](ads.md).
