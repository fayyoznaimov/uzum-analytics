import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { BUSINESS_EXPENSE_AMOUNT_MAX, BUSINESS_EXPENSE_KEYS, BUSINESS_EXPENSE_NOTE_MAX, BusinessExpenseCategory } from '../../common/business-expenses';
import { AuthGuard } from '../auth/auth.guard';
import { BusinessExpensesService } from './business-expenses.service';

class BusinessExpenseDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) day!: string;
  @IsIn(BUSINESS_EXPENSE_KEYS) category!: BusinessExpenseCategory;
  @IsNumber() @Min(0.01) @Max(BUSINESS_EXPENSE_AMOUNT_MAX) amount!: number;
  @IsOptional() @IsString() @MaxLength(BUSINESS_EXPENSE_NOTE_MAX) note?: string;
}

/** Свои расходы бизнеса (зарплата, аренда, съёмка, сервисы) — common/business-expenses.ts. */
@UseGuards(AuthGuard)
@Controller('business-expenses')
export class BusinessExpensesController {
  constructor(private readonly service: BusinessExpensesService) {}

  @Get() list(@Query('from') from?: string, @Query('to') to?: string) { return this.service.list({ from, to }); }
  @Post() create(@Body() dto: BusinessExpenseDto) { return this.service.create(dto); }
  @Put(':id') update(@Param('id') id: string, @Body() dto: BusinessExpenseDto) { return this.service.update(id, dto); }
  @Delete(':id') remove(@Param('id') id: string) { return this.service.remove(id); }
}
