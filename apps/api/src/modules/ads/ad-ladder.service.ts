import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AdBotAction, AdBotStats, normalizeQuery } from '../../common/ad-bot';
import { activeCapTests, activeFocus, activeYield, AD_LADDER_DEFAULTS, AdLadderConfig, campaignLabel, colourStockBlock, colourTitle, formatLadderDetails, formatLadderReport, launchCampaigns, LadderCampaignSummary, LadderDecision, LadderKeyword, ladderCampaigns, ladderEnabled, ladderKey, planLadderBids } from '../../common/ad-ladder';
import { AD_LADDER_CAP_TESTS, AD_LADDER_FOCUS, AD_LADDER_HOLD_TOP, AD_LADDER_LAUNCH_UNTIL, AD_LADDER_NARROW, AD_LADDER_ORGANIC, AD_LADDER_YIELD } from '../../common/ad-ladder-plan';
import { shiftDay, tashkentDay } from '../../common/auto-pricing';
import { emptyStreak, failureText, markNotified, recordFailure, recordSuccess, recoveryText } from '../../common/failure-alert';
import { PrismaService } from '../../common/prisma.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { AdBotService } from './ad-bot.service';
import { AutoBidderService } from './auto-bidder.service';


/** Час по Ташкенту (0–23). */
const tashkentHour = (date: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', hourCycle: 'h23' }).format(date));

/** Часы отчёта в Telegram (AD_LADDER_REPORT_HOURS, по умолчанию 10): сверка идёт каждый час, отчёт — только в эти часы.
 * С 09.11.2026 один раз в день (владелец: отчёт длинный, не читаю): расход и ДРР в нём за 7 дней из Cube, который
 * обновляется раз в сутки утром, — вечерний отчёт повторял утренние цифры. */
export function ladderReportHours(): number[] {
  const hours = String(process.env.AD_LADDER_REPORT_HOURS ?? '10').split(',').map((h) => Number(h.trim())).filter((h) => Number.isInteger(h) && h >= 0 && h < 24);
  return hours.length ? hours.sort((a, b) => a - b) : [10];
}

/**
 * «Лестница ставок»: каждый час (AD_LADDER_CRON, по умолчанию в :30 по Ташкенту; 17.10.2026 владелец: «можно чекать каждый
 * час?» — раньше раз в день в 10:30, но лестница за день гуляет вдвое) снимает лестницу охвата кабинета по каждому
 * слову кампаний ladderCampaigns() и ставит ставки по правилу common/ad-ladder.ts — на каждом запросе в топ-10 один-два
 * самых дешёвых цвета, остальные ниже топ-10, без переплаты. Владелец 16.10.2026: «сверяй лестницы раз в день и правь
 * ставки сам, итог присылай мне» — поэтому ставки меняются сразу; AD_LADDER_APPLY=false — только предложения,
 * AD_LADDER_ENABLED=false — выключено. Ставки этих кампаний рекламный бот больше не трогает (managed), минус-слова — да.
 * Правки идут тем же PUT кампании (AdBotService.apply), журнал — AdBotChange с причиной «лестница: …», отчёт — Telegram.
 */
@Injectable()
export class AdLadderService {
  private readonly logger = new Logger(AdLadderService.name);
  private running = false;
  // Сбои запусков по расписанию: в Telegram — со второго подряд (разовый 401/403 Uzum проходит к следующему часу).
  private failureStreak = emptyStreak();

  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
    private readonly adBot: AdBotService,
    private readonly autoBidder: AutoBidderService,
  ) {}

  applyEnabled() { return process.env.AD_LADDER_APPLY !== 'false'; }

  config(): AdLadderConfig {
    const max = Number(process.env.AD_BOT_MAX_BID);
    const drr = Number(process.env.AD_AGENT_MAX_DRR_PERCENT);
    const minStock = Number(process.env.AD_LADDER_MIN_STOCK);
    return {
      ...AD_LADDER_DEFAULTS,
      minStock: Number.isFinite(minStock) && minStock >= 1 ? Math.floor(minStock) : AD_LADDER_DEFAULTS.minStock,
      maxBid: Number.isFinite(max) && max > 0 ? max : AD_LADDER_DEFAULTS.maxBid,
      maxDrrPercent: Number.isFinite(drr) && drr > 0 ? drr : AD_LADDER_DEFAULTS.maxDrrPercent,
    };
  }

  @Cron(process.env.AD_LADDER_CRON || '30 * * * *', { name: 'ad-ladder', timeZone: 'Asia/Tashkent' })
  async scheduled() {
    if (!ladderEnabled()) return;
    this.logger.log('Лестница ставок: запуск по расписанию');
    try {
      const hours = ladderReportHours();
      const hour = tashkentHour(new Date());
      await this.run({ apply: this.applyEnabled(), notify: hours.includes(hour), since: hours.includes(hour) ? this.previousReportHour(hours, hour) : undefined });
      const success = recordSuccess(this.failureStreak, Date.now());
      this.failureStreak = success.streak;
      if (success.recovered) await this.integrations.notifyTelegram(recoveryText('Лестница ставок', success.failedForMs), 'notifyAgents').catch(() => undefined);
    } catch (error: any) {
      const message = String(error?.message || error);
      this.logger.error(`Лестница ставок: ${message}`);
      const now = Date.now();
      const failure = recordFailure(this.failureStreak, now);
      this.failureStreak = failure.streak;
      if (failure.notify && await this.integrations.notifyTelegram(failureText('Лестница ставок', message, failure.streak, now), 'notifyAgents').catch(() => false)) {
        this.failureStreak = markNotified(this.failureStreak, now);
      }
    }
  }

  /** Сколько часов назад был предыдущий отчёт (для строки «правок с прошлого отчёта»). */
  private previousReportHour(hours: number[], hour: number): number {
    const before = hours.filter((h) => h < hour);
    const prev = before.length ? before[before.length - 1] : hours[hours.length - 1] - 24;
    return hour - prev;
  }

  /** Слова, которые лестница правила за последние hours часов (ключ «кампания|цвет|запрос»). */
  private async recentKeys(campaignIds: string[], hours: number): Promise<{ keys: Set<string>; count: number }> {
    const rows: Array<{ campaignId: string; skuGroupId: string; query: string }> = await this.prisma.adBotChange.findMany({
      where: { campaignId: { in: campaignIds }, status: 'SENT', dryRun: false, reason: { startsWith: 'лестница' }, createdAt: { gte: new Date(Date.now() - hours * 3_600_000) } },
      select: { campaignId: true, skuGroupId: true, query: true },
    }).catch(() => [] as Array<{ campaignId: string; skuGroupId: string; query: string }>);
    return { keys: new Set(rows.map((row) => ladderKey(row))), count: rows.length };
  }

  /** since — часов с прошлого отчёта: в отчёт добавляется число правок лестницы за это время. */
  async run(options: { apply: boolean; notify: boolean; campaignIds?: string[]; since?: number }): Promise<{ decisions: LadderDecision[]; failed: number; report: string; details: string; notes: string[] }> {
    if (this.running) throw new Error('лестница ставок уже выполняется');
    this.running = true;
    try {
      const today = tashkentDay(new Date());
      const ids = new Set(options.campaignIds ?? ladderCampaigns());
      const sellerId = await this.adBot.sellerId(today);
      const campaigns = (await this.adBot.listCampaigns(sellerId, today)).filter((row) => ids.has(row.id));
      // notes — сбои и то, что владелец должен знать (идут в Telegram); info — служебное (тесты, льготы), только в подробностях.
      const notes: string[] = [];
      const info: string[] = [];
      for (const id of ids) if (!campaigns.some((row) => row.id === id)) notes.push(`кампания ${campaignLabel(id)} не активна — пропущена`);
      const cfg = this.config();
      const yields = activeYield(today, [...AD_LADDER_YIELD, ...AD_LADDER_ORGANIC]).filter((row) => ids.has(row.campaignId));
      const loaded: Array<{ campaignId: string; keyword: Awaited<ReturnType<AdBotService['loadKeywords']>>[number] }> = [];
      for (const campaign of campaigns) for (const keyword of await this.adBot.loadKeywords(campaign)) loaded.push({ campaignId: campaign.id, keyword });
      // Остатки цветов по размерам: цвет без размера запроса в наличии в топ-10 не держим (common/ad-ladder.ts → colourStockBlock).
      const skus = await this.adBot.colourSkus([...new Set(loaded.map((row) => row.keyword.skuGroupId))]).catch((error: any) => {
        notes.push(`остатки цветов не получены — наличие размеров не проверялось (${String(error?.message || error).slice(0, 100)})`);
        return null;
      });
      const keywords: LadderKeyword[] = [];
      const byCampaign = new Map<string, LadderKeyword[]>();
      const ladderErrors: string[] = [];
      let skipped = 0;
      for (const { campaignId, keyword } of loaded) {
        const colourSkus = skus?.get(keyword.skuGroupId) ?? null;
        // Фраза, отданная органике или другой карточке, и цвет без остатка идут на минимум без лестницы — её не читаем:
        // 400–600 запросов к кабинету в час и были причиной, по которой Cloudflare закрывал серверу доступ.
        const free = yields.some((row) => row.campaignId === keyword.campaignId && row.query.test(normalizeQuery(keyword.query))) || Boolean(colourStockBlock(keyword.query, colourSkus, cfg.minStock));
        if (free) skipped++;
        const ladder = free ? null : await this.autoBidder.ladder(keyword).catch((error: any) => {
          ladderErrors.push(`«${keyword.query}»: ${String(error?.message || error).slice(0, 100)}`);
          return null;
        });
        const row: LadderKeyword = { ...keyword, ladder, skus: colourSkus };
        keywords.push(row);
        byCampaign.set(campaignId, [...(byCampaign.get(campaignId) ?? []), row]);
      }
      if (skipped) info.push(`лестница кабинета не читалась по ${skipped} из ${loaded.length} объявлений: они и так на минимуме (органика, уступка, нет остатка)`);
      // Статистика слов из Cube (ключ «цвет|запрос», все id объявления — Uzum пересоздаёт его при каждой правке):
      // 7 дней — для ДРР слова и кампании, с понедельника — для недельного бюджета. Нет данных — правила ДРР молчат.
      const statKey = (row: { skuGroupId: string; query: string }) => `${row.skuGroupId}|${normalizeQuery(row.query)}`;
      const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
      const monday = shiftDay(today, -((dow + 6) % 7));
      const stats7 = await this.adBot.keywordStatsByKey(sellerId, keywords, shiftDay(today, -6), today).catch((error: any) => {
        notes.push(`статистика слов не получена — ДРР не проверялся (${String(error?.message || error).slice(0, 100)})`);
        return null;
      });
      const statsWeek = await this.adBot.keywordStatsByKey(sellerId, keywords, monday, today).catch(() => null);
      for (const row of keywords) row.stats7 = stats7?.get(statKey(row)) ?? null;
      if (ladderErrors.length) {
        notes.push(`лестница кабинета не получена по ${ladderErrors.length} фразам (${ladderErrors[0]})`);
        info.push(...ladderErrors);
      }
      const titles = new Map<string, string>();
      for (const [groupId, list] of skus ?? []) { const name = colourTitle(list); if (name) titles.set(groupId, name); }
      const summaries: LadderCampaignSummary[] = campaigns.map((campaign) => {
        const rows = byCampaign.get(campaign.id) ?? [];
        const keys = [...new Set(rows.map(statKey))];
        const sum = (map: Map<string, AdBotStats> | null, field: 'spend' | 'revenue' | 'sold') => keys.reduce((total, key) => total + (map?.get(key)?.[field] ?? 0), 0);
        // Полных дней недели с данными: расход за сегодня Cube отдаёт только завтра утром.
        return {
          name: campaignLabel(campaign.id, campaign.name), spend7: sum(stats7, 'spend'), revenue7: sum(stats7, 'revenue'), sold7: sum(stats7, 'sold'),
          weekSpend: sum(statsWeek, 'spend'), weeklyBudget: Number(campaign.budgetConfig?.weeklyAmount) || null, daysPassed: (dow + 6) % 7,
        };
      });
      const recent = await this.recentKeys([...ids], cfg.cooldownHours);
      const launch = launchCampaigns(today, AD_LADDER_LAUNCH_UNTIL);
      for (const id of launch) if (ids.has(id)) info.push(`кампания ${campaignLabel(id)}: льгота запуска — ДРР не проверяется`);
      const tests = activeCapTests(today, AD_LADDER_CAP_TESTS).filter((row) => ids.has(row.campaignId));
      for (const test of tests) info.push(`тест потолка: ${campaignLabel(test.campaignId)}, ${titles.get(test.skuGroupId) ?? test.skuGroupId} «${test.query}» — топ-10 до ${test.cap.toLocaleString('ru-RU')} до ${test.until}, стоп при ДРР > ${test.maxDrr} %`);
      const focus = activeFocus(today, AD_LADDER_FOCUS).filter((row) => ids.has(row.campaignId));
      for (const row of focus) info.push(`акцент до ${row.until}: ${row.note} — потолок ДРР ${row.maxDrr} %`);
      const organicYields = yields.filter((row) => row.to.startsWith('органике'));
      for (const row of yields) if (!organicYields.includes(row)) info.push(`уступка до ${row.until}: ${row.note} — ставка на минимум`);
      if (organicYields.length) info.push(`органика: ${organicYields.length} пар «карточка + запрос» в топ-10 без рекламы — их реклама на минимуме до ${organicYields[0].until}`);
      const decisions = planLadderBids(keywords, cfg, recent.keys, launch, AD_LADDER_HOLD_TOP, tests, AD_LADDER_NARROW, focus, yields);
      const actions = decisions.map((row) => row.action).filter((row): row is AdBotAction => Boolean(row));
      let failed = 0;
      if (options.apply && actions.length) {
        const empty = { stats14: new Map<string, AdBotStats>(), stats7: new Map<string, AdBotStats>() };
        const outcomes = await this.adBot.apply(actions, new Map(campaigns.map((row) => [row.id, row])), empty);
        failed = outcomes.filter((row) => !row.ok).length;
      }
      const edits = options.since ? { count: (await this.recentKeys([...ids], options.since)).count, hours: options.since } : undefined;
      const report = formatLadderReport(decisions, { apply: options.apply, failed, notes: notes.slice(0, 5), campaigns: summaries, titles, edits, minStock: cfg.minStock });
      const details = formatLadderDetails(decisions, { titles, info });
      if (options.notify || failed) {
        await this.integrations.notifyTelegram(report, 'notifyAgents').catch((error: any) => this.logger.warn(`Лестница ставок: Telegram — ${error?.message || error}`));
      }
      this.logger.log(`Лестница ставок: правок ${actions.length}, не прошло ${failed}`);
      return { decisions, failed, report, details, notes };
    } finally {
      this.running = false;
    }
  }
}
