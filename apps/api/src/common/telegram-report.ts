/**
 * Итоги в Telegram: вчера (каждый день), прошлая неделя (по понедельникам) и прошлый месяц (1-го числа).
 * 01.12.2026 владелец: «бот должен отправлять итоги дня, недели и месяца: сколько заказов, сколько выкуплено, сколько расход
 * и за что, какая маржа». До этого ежедневный отчёт в 09:00 считал сегодняшний день — первые 9 часов, а не вчера, и
 * печатал прибыль, даже когда она не известна целиком.
 *
 * Модуль чистый: периоды и текст. Цифры — из DashboardService.overview через buildMiniAppSummary (те же правила
 * «известно / на сейчас / не рассчитана», что в мини-приложении).
 */
import { profitAfterOwnExpenses } from './business-expenses';
import type { MiniAppSummary } from './telegram-miniapp';

export type ReportKind = 'day' | 'week' | 'month';
export type ReportRange = { kind: ReportKind; from: string; to: string; title: string };

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

const shift = (day: string, delta: number) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
};
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const ddmm = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;

/** Какие отчёты положены в этот день (Ташкент): вчера — всегда, неделя — по понедельникам, месяц — 1-го числа. */
export function reportsDue(today: string): ReportKind[] {
  const kinds: ReportKind[] = ['day'];
  if (weekday(today) === 1) kinds.push('week');
  if (today.slice(8, 10) === '01') kinds.push('month');
  return kinds;
}

/** Закрытый период отчёта: вчера, прошлая неделя пн–вс, прошлый календарный месяц. */
export function reportRange(kind: ReportKind, today: string): ReportRange {
  if (kind === 'week') {
    const back = (weekday(today) + 6) % 7; // дней с понедельника этой недели
    const to = shift(today, -back - 1);
    const from = shift(to, -6);
    return { kind, from, to, title: `неделя ${ddmm(from)}–${ddmm(to)}` };
  }
  if (kind === 'month') {
    const to = shift(`${today.slice(0, 7)}-01`, -1);
    const from = `${to.slice(0, 7)}-01`;
    return { kind, from, to, title: `${MONTHS[Number(to.slice(5, 7)) - 1]} ${to.slice(0, 4)}` };
  }
  const day = shift(today, -1);
  return { kind, from: day, to: day, title: `${ddmm(day)} (${WEEKDAYS[weekday(day)]})` };
}

/** Деньги коротко: 4,6 млн / 180 тыс. / 950 сум. */
export function shortMoney(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toLocaleString('ru-RU', { maximumFractionDigits: abs >= 10_000_000 ? 1 : 2 })} млн`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000).toLocaleString('ru-RU')} тыс.`;
  return `${sign}${Math.round(abs).toLocaleString('ru-RU')} сум`;
}

const pct = (value: number) => `${value.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} %`;
const signedPct = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(Math.round(value))} %`;

export type ReportFeeRow = { code: string; label: string; amount: number };

/** Хранение, штрафы и прочие сборы Uzum из finance/expenses — по смыслу, а не по коду (С000003 бывает и кириллицей). */
export function groupOtherFees(rows: ReportFeeRow[], residual = 0): Array<{ label: string; amount: number }> {
  const groups = new Map<string, number>();
  const add = (label: string, amount: number) => { if (amount) groups.set(label, (groups.get(label) ?? 0) + amount); };
  for (const row of rows) {
    // Код бывает латиницей и кириллицей (C000007 / С000004), подпись — по-русски или по-узбекски («jarima», «saqlash»).
    const code = String(row.code || '').trim().replace(/^[СсCc]/, 'c').toLowerCase();
    const text = String(row.label || '').toLowerCase();
    if (/^c00000[34]$/.test(code) || /хранени|saqlash/.test(text)) add('хранение', row.amount);
    else if (/^c000007$/.test(code) || /штраф|jarima/.test(text)) add('штрафы приёмки', row.amount);
    else if (/asosiy xizmat|основная услуга/.test(text)) add('основная услуга Uzum', row.amount);
    else add('прочие сборы Uzum', row.amount);
  }
  add('прочие удержания Uzum', residual);
  return [...groups.entries()].map(([label, amount]) => ({ label, amount })).filter((row) => Math.abs(row.amount) >= 1).sort((a, b) => b.amount - a.amount);
}

export type WaitingOrderRow = { units: number; revenue: number; payout: number; payoutReported: boolean; orderedAt: Date | null };
export type WaitingSummary = { orders: number; units: number; revenue: number; payout: number | null; staleUnits: number; staleDays: number };

/**
 * Заказы, которые ждут выкупа прямо сейчас (состояние WAITING), — не только заказы дня отчёта. 01.12.2026 владелец:
 * «добавить, сколько заказов ожидают оплаты, помимо сегодняшних заказов». К выплате — только если Uzum сообщил выплату
 * по каждому такому заказу, иначе сумма была бы неполной. «Дольше 7 дней» — как в панели: на 8-й день Uzum обычно
 * снимает бронь.
 */
export function summarizeWaiting(rows: WaitingOrderRow[], now: Date = new Date(), staleDays = 7): WaitingSummary {
  const cutoff = now.getTime() - staleDays * 86_400_000;
  return {
    orders: rows.length,
    units: rows.reduce((total, row) => total + row.units, 0),
    revenue: rows.reduce((total, row) => total + row.revenue, 0),
    payout: rows.every((row) => row.payoutReported) ? rows.reduce((total, row) => total + row.payout, 0) : null,
    staleUnits: rows.filter((row) => row.orderedAt && row.orderedAt.getTime() < cutoff).reduce((total, row) => total + row.units, 0),
    staleDays,
  };
}

export type ReportInput = {
  range: ReportRange;
  summary: MiniAppSummary;
  /** Ждут выкупа сейчас (все такие заказы, не только за день отчёта); null — не показываем. */
  waiting?: WaitingSummary | null;
  /** overview.otherFees.breakdown — хранение, штрафы, доп. услуги. */
  fees: ReportFeeRow[];
  /** Прочие удержания из выплаты заказов (overview.metrics.otherMarketplaceDeductions). */
  deductions: number;
  /** Изменение к прошлому такому же периоду, % (overview.comparison.deltas); null — не сравниваем. */
  delta?: { units: number | null; revenue: number | null; profit: number | null } | null;
  /**
   * Свои расходы бизнеса за период (business-expenses.ts); пусто или 0 — строки нет. Передаётся только в отчёт за месяц:
   * зарплата и аренда записываются одним днём, в неделе они дали бы случайный минус.
   */
  ownExpenses?: number | null;
};

/** Текст отчёта: итог, строка на статью расхода, прибыль с пометкой «точно / на сейчас / не рассчитана». */
export function formatPeriodReport(input: ReportInput): string {
  const { range, summary: s } = input;
  const head = range.kind === 'day' ? `📊 Итоги дня ${range.title}` : range.kind === 'week' ? `📅 Итоги недели ${range.title.replace(/^неделя /, '')}` : `🗓 Итоги месяца: ${range.title}`;
  const lines = [head];
  lines.push(`Заказали: ${s.ordered.units} шт на ${shortMoney(s.ordered.revenue)}`);
  const bought = `Выкупили: ${s.bought.units} шт на ${shortMoney(s.bought.revenue)}, к выплате ${shortMoney(s.bought.payout)}`;
  lines.push(bought);
  // returns.amount — возврат логистического сбора Uzum, а не стоимость товара, поэтому только штуки.
  if (s.returns.units > 0) lines.push(`Возвраты: ${s.returns.units} шт`);
  const w = input.waiting;
  if (w && w.units > 0) {
    const payout = w.payout !== null ? `, к выплате ${shortMoney(w.payout)}` : '';
    const stale = w.staleUnits > 0 ? ` (из них дольше ${w.staleDays} дней — ${w.staleUnits} шт)` : '';
    lines.push(`Ждут выкупа сейчас: ${w.units} шт на ${shortMoney(w.revenue)}${payout}${stale}`);
  }
  const d = input.delta;
  if (d && (d.units !== null || d.revenue !== null)) {
    const parts = [d.units !== null ? `выкуп ${signedPct(d.units)}` : null, d.revenue !== null ? `выручка ${signedPct(d.revenue)}` : null].filter(Boolean);
    lines.push(`${range.kind === 'week' ? 'К прошлой неделе' : 'К прошлому месяцу'}: ${parts.join(', ')}`);
  }

  const e = s.expenses;
  const fees = groupOtherFees(input.fees, input.deductions);
  const feeTotal = fees.reduce((total, row) => total + row.amount, 0);
  const total = e.cogs + e.commission + e.logistics + e.advertising + e.tax + feeTotal;
  lines.push('', `Расходы: ${shortMoney(total)}`);
  const share = (value: number) => (s.bought.revenue > 0 ? ` (${pct(value / s.bought.revenue * 100)})` : '');
  if (e.cogs) lines.push(`• себестоимость ${shortMoney(e.cogs)}`);
  if (e.commission) lines.push(`• комиссия Uzum ${shortMoney(e.commission)}${share(e.commission)}`);
  if (e.logistics) lines.push(`• логистика Uzum ${shortMoney(e.logistics)}`);
  if (e.advertising || s.advertising.hasEstimate) {
    const split = [s.advertising.topPromotion ? `Буст в ТОП ${shortMoney(s.advertising.topPromotion)}` : null, s.advertising.orderBoost ? `Буст заказов ${shortMoney(s.advertising.orderBoost)}` : null].filter(Boolean);
    const tail = s.advertising.mayBeIncomplete ? ' — за последний день Uzum ещё не всё списал' : '';
    lines.push(`• реклама ${shortMoney(e.advertising)}${share(e.advertising)}${split.length > 1 ? `: ${split.join(', ')}` : ''}${tail}`);
  }
  for (const row of fees) lines.push(`• ${row.label} ${shortMoney(row.amount)}`);
  if (e.tax) lines.push(`• налог ${shortMoney(e.tax)}`);

  lines.push('');
  // «На сейчас» — только когда ждём одну рекламу за свежий день (число может лишь уточниться вниз). Без себестоимости или
  // без отчёта Uzum о выплате прибыль не считаем вовсе: иначе она была бы завышена (инвариант «известно / не рассчитана»).
  const blocking = s.profit.pending.filter((reason) => !reason.startsWith('реклама'));
  if (s.profit.net !== null) {
    lines.push(`Прибыль: ${shortMoney(s.profit.net)}${s.profit.marginPercent !== null ? ` · маржа ${pct(s.profit.marginPercent)}` : ''}`);
  } else if (s.profit.current !== null && !blocking.length) {
    const margin = s.profit.currentMarginPercent !== null ? ` · маржа ${pct(s.profit.currentMarginPercent)}` : '';
    lines.push(`Прибыль на сейчас: ${shortMoney(s.profit.current)}${margin}`);
    if (s.profit.pending.length) lines.push(`Уточнится: ${s.profit.pending.join('; ')}`);
  } else {
    const reasons = blocking.length ? blocking : s.profit.pending;
    lines.push(`Прибыль: не рассчитана${reasons.length ? ` — ${reasons.join('; ')}` : ''}`);
  }
  if (d && d.profit !== null && s.profit.net !== null) lines.push(`Прибыль к прошлому периоду: ${signedPct(d.profit)}`);
  // Свои расходы не входят в «Прибыль» выше (она по товарам) — отдельная строка; без рассчитанной прибыли остаток не печатаем.
  const own = Number(input.ownExpenses) || 0;
  if (own > 0) {
    const closed = s.profit.net !== null;
    const base = closed ? s.profit.net : blocking.length ? null : s.profit.current;
    const after = profitAfterOwnExpenses(base, base !== null, own);
    lines.push(`Свои расходы: ${shortMoney(own)}${after === null ? '' : ` · после них ${closed ? '' : 'на сейчас '}${shortMoney(after)}`}`);
  }
  if (range.kind !== 'day') {
    const days = Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000) + 1;
    if (days > 1) lines.push(`В среднем в день: заказов ${(s.ordered.units / days).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} шт, выкупов ${(s.bought.units / days).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} шт`);
  }
  return lines.join('\n');
}
