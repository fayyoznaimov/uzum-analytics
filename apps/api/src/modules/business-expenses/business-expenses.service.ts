import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BUSINESS_EXPENSE_CATEGORIES, BusinessExpenseInput, BusinessExpenseLike, normalizeBusinessExpense, summarizeBusinessExpenses } from '../../common/business-expenses';
import { PeriodQuery, resolvePeriod } from '../../common/period';
import { PrismaService } from '../../common/prisma.service';

const toLike = (row: any): BusinessExpenseLike => ({ id: row.id, day: row.day, category: row.category, amount: Number(row.amount), note: row.note ?? null, createdAt: row.createdAt });

@Injectable()
export class BusinessExpensesService {
  constructor(private readonly prisma: PrismaService) {}

  private async activeShop() {
    const shop = await this.prisma.shop.findFirst({ where: { isActive: true } });
    if (!shop) throw new BadRequestException('Активный магазин не найден');
    return shop;
  }

  private normalize(input: BusinessExpenseInput) {
    try { return normalizeBusinessExpense(input); } catch (error: any) { throw new BadRequestException(error?.message || 'Не удалось прочитать расход'); }
  }

  /** Свои расходы за период (дни по Ташкенту, включительно): итог, разбивка по категориям, строки. */
  async list(query: PeriodQuery = {}) {
    const shop = await this.activeShop();
    const period = resolvePeriod({ ...query, compare: false });
    const rows = await this.prisma.businessExpense.findMany({ where: { shopId: shop.id, day: { gte: period.fromDate, lte: period.toDate } } });
    return {
      period: { from: period.fromDate, to: period.toDate, days: period.days },
      categories: BUSINESS_EXPENSE_CATEGORIES,
      ...summarizeBusinessExpenses(rows.map(toLike), period.fromDate, period.toDate),
    };
  }

  async create(input: BusinessExpenseInput) {
    const shop = await this.activeShop();
    return toLike(await this.prisma.businessExpense.create({ data: { shopId: shop.id, ...this.normalize(input) } }));
  }

  async update(id: string, input: BusinessExpenseInput) {
    const shop = await this.activeShop();
    const data = this.normalize(input);
    const existing = await this.prisma.businessExpense.findFirst({ where: { id, shopId: shop.id } });
    if (!existing) throw new NotFoundException('Расход не найден');
    return toLike(await this.prisma.businessExpense.update({ where: { id }, data }));
  }

  async remove(id: string) {
    const shop = await this.activeShop();
    const existing = await this.prisma.businessExpense.findFirst({ where: { id, shopId: shop.id } });
    if (!existing) throw new NotFoundException('Расход не найден');
    await this.prisma.businessExpense.delete({ where: { id } });
    return { ok: true };
  }
}
