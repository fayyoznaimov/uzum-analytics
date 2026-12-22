import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { IntegrationType } from '@prisma/client';
import { classifyStoredOrder } from '../../common/order-state';
import { PrismaService } from '../../common/prisma.service';
import { buildMiniAppSummary } from '../../common/telegram-miniapp';
import { formatPeriodReport, reportRange, ReportKind, reportsDue, summarizeWaiting } from '../../common/telegram-report';
import { DashboardService } from '../dashboard/dashboard.service';
import { IntegrationsService } from '../integrations/integrations.service';

/**
 * Итоги в Telegram в «Время ежедневного отчёта» (Настройки → Telegram, по умолчанию 09:00 Ташкент): каждый день — вчера,
 * по понедельникам ещё прошлая неделя, 1-го числа — прошлый месяц (common/telegram-report.ts). Каждый отчёт уходит один раз:
 * отметка в NotificationLog ставится только после отправки. Выключатель — «Ежедневный отчёт» (notifyDailyDigest).
 * Итог дня закрепляется в чате, а вчерашний открепляется (message_id хранится в payload отметки).
 */
@Injectable()
export class DigestService {
  private readonly logger = new Logger(DigestService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly dashboard: DashboardService,
    private readonly integrations: IntegrationsService,
  ) {}

  private tashkentParts() {
    const now = new Date();
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    return { date, time };
  }

  @Cron('* * * * *')
  async scheduledDigest() {
    try {
      const telegram = await this.integrations.getPlain(IntegrationType.TELEGRAM);
      if (!telegram?.token || telegram.metadata?.notifyDailyDigest === false) return;
      const { date, time } = this.tashkentParts();
      const configured = String(telegram.metadata?.dailyDigestTime || '09:00');
      if (time !== configured) return;
      for (const kind of reportsDue(date)) {
        try {
          await this.periodReport(kind, { send: true, today: date });
        } catch (error: any) {
          this.logger.error(`Отчёт «${kind}» не отправлен: ${error?.message || error}`);
        }
      }
    } catch (error: any) {
      this.logger.error(`Daily digest failed: ${error?.message || error}`);
    }
  }

  /** Отчёт за закрытый период. send: false — только текст (проверка без отправки). */
  async periodReport(kind: ReportKind, options: { send?: boolean; today?: string } = {}) {
    const today = options.today || this.tashkentParts().date;
    const range = reportRange(kind, today);
    const dedupeKey = `period-report:${kind}:${range.from}`;
    if (options.send && await this.prisma.notificationLog.findUnique({ where: { dedupeKey } })) return { range, sent: false, text: null, skipped: 'уже отправлен' };
    const overview: any = await this.dashboard.overview({ from: range.from, to: range.to, compare: kind === 'day' ? 'false' : 'true' });
    if (overview?.empty) return { range, sent: false, text: null, skipped: 'нет данных' };
    const summary = buildMiniAppSummary(overview, { key: kind === 'day' ? 'yesterday' : kind, from: range.from, to: range.to, title: range.title });
    const deltas = overview?.comparison?.deltas;
    const pick = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : null);
    const text = formatPeriodReport({
      range,
      summary,
      waiting: kind === 'day' ? await this.waitingNow() : null,
      fees: Array.isArray(overview?.otherFees?.breakdown) ? overview.otherFees.breakdown.map((row: any) => ({ code: String(row?.code || ''), label: String(row?.label || ''), amount: Number(row?.amount) || 0 })) : [],
      deductions: Number(overview?.metrics?.otherMarketplaceDeductions) || 0,
      delta: deltas ? { units: pick(deltas.units), revenue: pick(deltas.revenue), profit: pick(deltas.profit) } : null,
      ownExpenses: kind === 'month' ? await this.ownExpenses(range.from, range.to) : null,
    });
    if (!options.send) return { range, sent: false, text, skipped: null };
    const type = kind === 'day' ? 'DAILY_DIGEST' : kind === 'week' ? 'WEEKLY_DIGEST' : 'MONTHLY_DIGEST';
    if (kind !== 'day') {
      const sent = await this.integrations.notifyTelegram(text, 'notifyDailyDigest');
      if (sent === false) return { range, sent: false, text, skipped: 'Telegram не принял сообщение' };
      await this.prisma.notificationLog.create({ data: { type, dedupeKey, payload: { from: range.from, to: range.to } } });
      return { range, sent: true, text, skipped: null };
    }
    // Итог дня закрепляется в чате, вчерашний открепляется — одна «закреплёнка», которая обновляется каждый день.
    const sent = await this.integrations.notifyTelegramPinned(text, 'notifyDailyDigest', await this.lastPinnedDigest());
    if (sent === false) return { range, sent: false, text, skipped: 'Telegram не принял сообщение' };
    if (sent.pinError) this.logger.warn(`Итог дня отправлен, но не закреплён: ${sent.pinError}`);
    await this.prisma.notificationLog.create({ data: { type, dedupeKey, payload: { from: range.from, to: range.to, messageId: sent.messageId, pinned: sent.pinned } } });
    return { range, sent: true, text, skipped: null, pinned: sent.pinned, pinError: sent.pinError };
  }

  /** message_id последнего закреплённого итога дня — его снимаем, когда закрепляем новый. */
  private async lastPinnedDigest() {
    const rows = await this.prisma.notificationLog.findMany({ where: { type: 'DAILY_DIGEST' }, orderBy: { sentAt: 'desc' }, take: 10, select: { payload: true } });
    for (const row of rows) {
      const payload = row.payload as { messageId?: unknown; pinned?: unknown } | null;
      if (payload?.pinned === true && Number.isInteger(Number(payload.messageId))) return Number(payload.messageId);
    }
    return null;
  }

  /** Заказы, которые ждут выкупа сейчас (WAITING), за 150 дней — то же окно, что у «зависших» заказов в панели. */
  private async waitingNow() {
    const shop = await this.prisma.shop.findFirst({ where: { isActive: true }, select: { id: true } });
    if (!shop) return null;
    const orders = await this.prisma.order.findMany({
      where: { shopId: shop.id, issuedAt: null, orderedAt: { gte: new Date(Date.now() - 150 * 86_400_000) } },
      select: { status: true, state: true, paidAt: true, returnedUnits: true, orderedAt: true, grossRevenue: true, payout: true, payoutReported: true, items: { select: { quantity: true } } },
    });
    const rows = orders.flatMap((order: any) => {
      const units = order.items.reduce((sum: number, item: any) => sum + item.quantity, 0);
      const state = classifyStoredOrder({ status: order.status, state: order.state, paidAt: order.paidAt, amount: units, amountReturns: order.returnedUnits });
      return state === 'WAITING' ? [{ units, revenue: Number(order.grossRevenue), payout: Number(order.payout), payoutReported: Boolean(order.payoutReported), orderedAt: order.orderedAt }] : [];
    });
    return summarizeWaiting(rows);
  }

  /** Свои расходы бизнеса за дни периода (экран «Свои расходы»); null — магазина нет. */
  private async ownExpenses(from: string, to: string) {
    const shop = await this.prisma.shop.findFirst({ where: { isActive: true }, select: { id: true } });
    if (!shop) return null;
    const rows = await this.prisma.businessExpense.findMany({ where: { shopId: shop.id, day: { gte: from, lte: to } }, select: { amount: true } });
    return rows.reduce((total: number, row: any) => total + Number(row.amount), 0);
  }
}
