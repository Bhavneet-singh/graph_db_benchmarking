import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export function resetCsv(filePath: string, header: string): void {
  const absPath = resolve(filePath);
  mkdirSync(dirname(absPath), { recursive: true });
  writeFileSync(absPath, header.endsWith('\n') ? header : `${header}\n`);
}

export function appendCsvRows(filePath: string, header: string, rows: Array<Array<number | string>>): void {
  if (rows.length === 0) return;

  const absPath = resolve(filePath);
  mkdirSync(dirname(absPath), { recursive: true });
  if (!existsSync(absPath)) {
    writeFileSync(absPath, header.endsWith('\n') ? header : `${header}\n`);
  }

  const lines = rows.map((row) => row.map(csvCell).join(','));
  appendFileSync(absPath, `${lines.join('\n')}\n`);
}

function csvCell(value: number | string): string {
  const raw = String(value);
  if (!/[",\n\r]/.test(raw)) return raw;
  return `"${raw.replace(/"/g, '""')}"`;
}
