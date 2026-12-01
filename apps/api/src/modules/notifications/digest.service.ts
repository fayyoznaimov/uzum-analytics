import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { IntegrationType } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { buildMiniAppSummary } from '../../common/telegram-miniapp';
import { formatPeriodReport, reportRange, ReportKind, reportsDue } from '../../common/telegram-report';
import { DashboardService } from '../dashboard/dashboard.service';
import { IntegrationsService } from '../integrations/integrations.service';

/**
 * Итоги в Telegram в «Время ежедневного отчёта» (Настройки → Telegram, по умолчанию 09:00 Ташкент): каждый день — вчера,
 * по понедельникам ещё прошлая неделя, 1-го числа — прошлый месяц (common/telegram-report.ts). Каждый отчёт уходит один раз:
 * отметка в NotificationLog ставится только после отправки. Выключатель — «Ежедневный отчёт» (notifyDailyDigest).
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
      fees: Array.isArray(overview?.otherFees?.breakdown) ? overview.otherFees.breakdown.map((row: any) => ({ code: String(row?.code || ''), label: String(row?.label || ''), amount: Number(row?.amount) || 0 })) : [],
      deductions: Number(overview?.metrics?.otherMarketplaceDeductions) || 0,
      delta: deltas ? { units: pick(deltas.units), revenue: pick(deltas.revenue), profit: pick(deltas.profit) } : null,
    });
    if (!options.send) return { range, sent: false, text, skipped: null };
    const sent = await this.integrations.notifyTelegram(text, 'notifyDailyDigest');
    if (sent === false) return { range, sent: false, text, skipped: 'Telegram не принял сообщение' };
    await this.prisma.notificationLog.create({ data: { type: kind === 'day' ? 'DAILY_DIGEST' : kind === 'week' ? 'WEEKLY_DIGEST' : 'MONTHLY_DIGEST', dedupeKey, payload: { from: range.from, to: range.to } } });
    return { range, sent: true, text, skipped: null };
  }
}
