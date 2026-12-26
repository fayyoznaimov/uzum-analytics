/**
 * Коды номенклатуры 1С для SKU (экран «Себестоимость»):
 *
 *   npx tsx apps/api/scripts/set-1c-codes.ts --file codes.json            показать «было → станет», ничего не меняет
 *   npx tsx apps/api/scripts/set-1c-codes.ts --file codes.json --apply    записать
 *
 * Файл — объект { "артикул SKU": "код" }; у комплекта коды через « + », пустая строка убирает код.
 * Меняется только Sku.code1c. Сам файл в Git не кладём.
 */
import { readFileSync } from 'node:fs';
import { PrismaService } from '../src/common/prisma.service';

async function main() {
  const index = process.argv.indexOf('--file');
  const file = index >= 0 ? process.argv[index + 1] : undefined;
  if (!file) throw new Error('Укажите --file codes.json');
  const apply = process.argv.includes('--apply');
  const codes = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
  for (const [sku, code] of Object.entries(codes)) {
    if (typeof code !== 'string' || !/^(\d+( \+ \d+)*)?$/.test(code)) throw new Error(`${sku}: код должен быть вида «5705» или «5705 + 5703»`);
  }
  const prisma = new PrismaService();
  try {
    const rows = await prisma.sku.findMany({ where: { sellerSku: { in: Object.keys(codes) } }, select: { id: true, sellerSku: true, code1c: true } });
    const known = new Set(rows.map((row) => row.sellerSku));
    const missing = Object.keys(codes).filter((sku) => !known.has(sku));
    if (missing.length) console.log(`Нет в базе: ${missing.join(', ')}`);
    const changes = rows
      .map((row) => ({ ...row, next: codes[row.sellerSku ?? ''] || null }))
      .filter((row) => row.next !== row.code1c);
    for (const row of changes) console.log(`${row.sellerSku}: ${row.code1c ?? '—'} → ${row.next ?? '—'}`);
    if (apply && changes.length) {
      await prisma.$transaction(changes.map((row) => prisma.sku.update({ where: { id: row.id }, data: { code1c: row.next } })));
    }
    console.log(`${apply ? 'Записано' : 'К записи'}: ${changes.length} из ${rows.length}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
