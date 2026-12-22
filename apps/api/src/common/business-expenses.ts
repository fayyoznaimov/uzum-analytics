/**
 * Свои расходы бизнеса — то, о чём Uzum не знает: зарплата, аренда, съёмка, сервисы.
 * Владелец 22.12.2026 выбрал это первым из разбора экрана «Финансы» SellerX («Свои расходы»).
 *
 * Правила:
 * - расход относится к дню записи: в период он попадает целиком или не попадает совсем;
 * - «чистая прибыль» по товарам (выплата − себестоимость − налог − реклама − сборы Uzum) не меняется,
 *   свои расходы вычитаются отдельной строкой «прибыль после своих расходов»;
 * - если прибыль по товарам не рассчитана (нет выплаты или себестоимости), «после своих расходов» тоже не считаем;
 * - закупка товара, упаковка на штуку, доставка поставки и налог с оборота сюда не вносятся —
 *   они уже вычтены из прибыли, отдельных категорий для них нет.
 */
export const BUSINESS_EXPENSE_CATEGORIES = [
  { key: 'SALARY', label: 'Зарплата' },
  { key: 'RENT', label: 'Аренда' },
  { key: 'CONTENT', label: 'Фото, видео, дизайн' },
  { key: 'SERVICES', label: 'Сервисы и подписки' },
  { key: 'MATERIALS', label: 'Материалы и расходники' },
  { key: 'TRANSPORT', label: 'Транспорт и доставка' },
  { key: 'ADS_OUTSIDE', label: 'Реклама вне Uzum' },
  { key: 'BANK', label: 'Банк и комиссии' },
  { key: 'OTHER', label: 'Прочее' },
] as const;

export type BusinessExpenseCategory = (typeof BUSINESS_EXPENSE_CATEGORIES)[number]['key'];
export const BUSINESS_EXPENSE_KEYS: BusinessExpenseCategory[] = BUSINESS_EXPENSE_CATEGORIES.map((category) => category.key);

export const BUSINESS_EXPENSE_NOTE_MAX = 300;
/** Потолок одной записи: опечатка с лишними нулями не должна обнулить прибыль года. */
export const BUSINESS_EXPENSE_AMOUNT_MAX = 10_000_000_000;

export type BusinessExpenseLike = { id: string; day: string; category: string; amount: number; note: string | null; createdAt?: Date | string | null };
export type BusinessExpenseInput = { day?: unknown; category?: unknown; amount?: unknown; note?: unknown };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Название категории; ключ, которого уже нет в списке, показываем как «Прочее», а не теряем запись. */
export function businessExpenseLabel(key: string): string {
  return BUSINESS_EXPENSE_CATEGORIES.find((category) => category.key === key)?.label ?? 'Прочее';
}

/** Настоящая ли это календарная дата (31 февраля — нет). */
export function isCalendarDay(day: string): boolean {
  if (!DAY_RE.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** Проверяет запись перед сохранением; ошибка — текстом для владельца. */
export function normalizeBusinessExpense(input: BusinessExpenseInput): { day: string; category: BusinessExpenseCategory; amount: number; note: string | null } {
  const day = String(input.day ?? '').trim();
  if (!isCalendarDay(day)) throw new Error('Укажите дату расхода');
  const category = String(input.category ?? '') as BusinessExpenseCategory;
  if (!BUSINESS_EXPENSE_KEYS.includes(category)) throw new Error('Выберите категорию расхода');
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Сумма должна быть больше нуля');
  if (amount > BUSINESS_EXPENSE_AMOUNT_MAX) throw new Error('Слишком большая сумма — проверьте нули');
  const note = String(input.note ?? '').trim();
  if (note.length > BUSINESS_EXPENSE_NOTE_MAX) throw new Error(`Заметка длиннее ${BUSINESS_EXPENSE_NOTE_MAX} знаков`);
  return { day, category, amount, note: note || null };
}

export type BusinessExpenseSummary = {
  total: number;
  count: number;
  byCategory: Array<{ key: string; label: string; amount: number; count: number; sharePercent: number }>;
  rows: Array<BusinessExpenseLike & { label: string }>;
};

/** Итог за период [from; to] (дни по Ташкенту, включительно): сумма, разбивка по категориям, строки от новых к старым. */
export function summarizeBusinessExpenses(entries: BusinessExpenseLike[], from: string, to: string): BusinessExpenseSummary {
  const inPeriod = entries.filter((entry) => entry.day >= from && entry.day <= to);
  const total = inPeriod.reduce((sum, entry) => sum + entry.amount, 0);
  const groups = new Map<string, { amount: number; count: number }>();
  for (const entry of inPeriod) {
    // Неизвестный ключ складываем в «Прочее», чтобы сумма категорий сходилась с итогом.
    const key = BUSINESS_EXPENSE_KEYS.includes(entry.category as BusinessExpenseCategory) ? entry.category : 'OTHER';
    const group = groups.get(key) ?? { amount: 0, count: 0 };
    group.amount += entry.amount;
    group.count += 1;
    groups.set(key, group);
  }
  const time = (value: BusinessExpenseLike['createdAt']) => (value ? new Date(value).getTime() : 0);
  return {
    total,
    count: inPeriod.length,
    byCategory: [...groups.entries()]
      .map(([key, group]) => ({ key, label: businessExpenseLabel(key), amount: group.amount, count: group.count, sharePercent: total ? (group.amount / total) * 100 : 0 }))
      .sort((a, b) => b.amount - a.amount),
    rows: [...inPeriod]
      .sort((a, b) => b.day.localeCompare(a.day) || time(b.createdAt) - time(a.createdAt))
      .map((entry) => ({ ...entry, label: businessExpenseLabel(entry.category) })),
  };
}

export type OwnExpenseMonthRow = {
  /** YYYY-MM по Ташкенту. */
  month: string;
  from: string; to: string; days: number;
  /** Месяц ещё идёт: цифры по сегодняшний день. */
  current: boolean;
  revenue: number; units: number; orders: number;
  /** Прибыль по товарам; null — не рассчитана (нет выплаты или себестоимости). */
  profit: number | null;
  /** false — в месяце есть свежие дни, за которые Uzum ещё не списал рекламу: цифра «на сейчас». */
  profitFinal: boolean;
  ownExpenses: number; ownCount: number;
  ownByCategory: Array<{ key: string; label: string; amount: number }>;
  /** null — расходы за месяц не внесены или прибыль не рассчитана. */
  afterOwn: number | null;
};

/**
 * Таблица «По месяцам»: к прибыли по товарам каждого месяца — свои расходы этого месяца и остаток.
 * Расход берётся по дню записи в границах месяца (идущий месяц — по сегодня).
 * Самые старые месяцы без выкупов и без расходов отбрасываются: магазина тогда ещё не было.
 */
export function ownExpenseMonths(
  months: Array<{ month: string; from: string; to: string; days: number; revenue: number; units: number; orders: number; profit: number; inputsKnown: boolean; final: boolean }>,
  entries: BusinessExpenseLike[],
  currentMonth: string,
): OwnExpenseMonthRow[] {
  const rows = [...months]
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((month) => {
      const own = summarizeBusinessExpenses(entries, month.from, month.to);
      return {
        month: month.month, from: month.from, to: month.to, days: month.days,
        current: month.month === currentMonth,
        revenue: month.revenue, units: month.units, orders: month.orders,
        profit: month.inputsKnown && Number.isFinite(month.profit) ? month.profit : null,
        profitFinal: month.inputsKnown && month.final,
        ownExpenses: own.total, ownCount: own.count,
        ownByCategory: own.byCategory.map(({ key, label, amount }) => ({ key, label, amount })),
        afterOwn: own.total > 0 ? profitAfterOwnExpenses(month.profit, month.inputsKnown, own.total) : null,
      };
    });
  while (rows.length > 1) {
    const oldest = rows[rows.length - 1];
    // Сборы Uzum без единого выкупа (хранение до первой продажи) — тоже жизнь магазина, такой месяц оставляем.
    if (oldest.orders > 0 || oldest.revenue !== 0 || oldest.ownExpenses > 0 || (oldest.profit ?? 0) !== 0) break;
    rows.pop();
  }
  return rows;
}

/**
 * Прибыль после своих расходов. null — когда прибыль по товарам ещё не рассчитана
 * (нет выплаты или себестоимости): вычитать расходы из неизвестной цифры нельзя.
 */
export function profitAfterOwnExpenses(profit: number | null | undefined, inputsKnown: boolean, ownExpenses: number): number | null {
  if (!inputsKnown || profit === null || profit === undefined || !Number.isFinite(profit)) return null;
  return profit - ownExpenses;
}
