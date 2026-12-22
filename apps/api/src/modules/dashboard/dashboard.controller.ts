import { BadRequestException, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { DigestService } from '../notifications/digest.service';
import { DashboardService } from './dashboard.service';

const REPORT_KINDS = ['day', 'week', 'month'] as const;
const reportKind = (value?: string) => {
  const kind = (value || 'day') as (typeof REPORT_KINDS)[number];
  if (!REPORT_KINDS.includes(kind)) throw new BadRequestException('kind: day, week или month');
  return kind;
};

@UseGuards(AuthGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private service: DashboardService, private digest: DigestService) {}
  @Get('overview')
  overview(@Query('from') from?: string,@Query('to') to?: string,@Query('compare') compare?: string,@Query('days') days?: string) {
    return this.service.overview({from,to,compare,days});
  }
  /** Таблица «По месяцам»: прибыль по товарам, свои расходы и остаток за последние months месяцев (1–12, по умолчанию 6). */
  @Get('monthly')
  monthly(@Query('months') months?: string) {
    return this.service.monthly(months);
  }
  /** Текст итогов для Telegram без отправки: kind = day (вчера) | week (прошлая неделя) | month (прошлый месяц). */
  @Get('telegram-report')
  telegramReport(@Query('kind') kind?: string) {
    return this.digest.periodReport(reportKind(kind), { send: false });
  }
  /** Отправить итоги в Telegram сейчас (один раз на период — повтор вернёт «уже отправлен»). */
  @Post('telegram-report')
  sendTelegramReport(@Query('kind') kind?: string) {
    return this.digest.periodReport(reportKind(kind), { send: true });
  }
}
