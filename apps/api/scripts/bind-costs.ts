/**
 * Себестоимость SKU от цены компании в $ (экран «Себестоимость», common/cost-binding.ts):
 *
 *   npx tsx apps/api/scripts/bind-costs.ts                              что изменится при текущих привязках и курсе
 *   npx tsx apps/api/scripts/bind-costs.ts --file links.json            то же + привязки из файла, ничего не меняет
 *   npx tsx apps/api/scripts/bind-costs.ts --file links.json --apply    записать привязки и пересчитать себестоимость
 *
 * Файл — объект { "артикул SKU": код товара компании } (код из «Долга поставщику»; null снимает привязку).
 * Меняются Sku.supplierItemCode и SkuCost (новая строка «цена в $ × курс последней оплаты»). Сам файл в Git не кладём.
 */
import { readFileSync } from 'node:fs';
import { PrismaService } from '../src/common/prisma.service';
import { CostsService } from '../src/modules/costs/costs.service';

async function main() {
  const index = process.argv.indexOf('--file');
  const file = index >= 0 ? process.argv[index + 1] : undefined;
  const apply = process.argv.includes('--apply');
  const links = file ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, number | null>) : {};
  const prisma = new PrismaService();
  try {
    const costs = new CostsService(prisma);
    const binding = await costs.binding();
    if (!binding.rate) throw new Error('В «Долге поставщику» нет ни одной оплаты с курсом — пересчитывать не по чему');
    const priced = new Set(binding.items.map((item) => item.code));
    for (const [sku, code] of Object.entries(links)) {
      if (code !== null && !priced.has(code)) throw new Error(`${sku}: товара компании с кодом ${code} и ценой в $ нет`);
    }
    const rows = await prisma.sku.findMany({ where: { sellerSku: { in: Object.keys(links) } }, select: { id: true, sellerSku: true, supplierItemCode: true } });
    const known = new Set(rows.map((row) => row.sellerSku));
    const missing = Object.keys(links).filter((sku) => !known.has(sku));
    if (missing.length) console.log(`Нет в базе: ${missing.join(', ')}`);
    const relink = rows.map((row) => ({ ...row, next: links[row.sellerSku ?? ''] ?? null })).filter((row) => row.next !== (row.supplierItemCode ?? null));
    console.log(`Курс ${binding.rate} (оплата ${binding.day}). Привязок к записи: ${relink.length} из ${rows.length}`);
    if (apply && relink.length) {
      await prisma.$transaction(relink.map((row) => prisma.sku.update({ where: { id: row.id }, data: { supplierItemCode: row.next } })));
    }
    const result = apply ? await costs.applyBoundCosts() : await costs.boundCostPlan(new Map(relink.map((row) => [row.id, row.next])));
    for (const change of result.changes) console.log(`${change.sellerSku}: ${change.from ?? '—'} → ${change.to} (код ${change.code}, ${change.priceUsd} $)`);
    console.log(`${apply ? 'Переписано' : 'К пересчёту'}: ${result.changes.length} SKU`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
