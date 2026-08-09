import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { calculateStats } from './src/stats';

function readCsvObjects(filePath: string): Record<string, string>[] {
  if (!existsSync(filePath)) return [];
  const text = readFileSync(filePath, 'utf8').trim();
  if (!text) return [];
  const [headerLine, ...lines] = text.split(/\r?\n/);
  const headers = headerLine.split(',');
  return lines.filter(Boolean).map((line) => {
    const cells = line.split(',');
    return Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']));
  });
}

function groupedP95(benchmark: string): Array<{ label: string; value: number }> {
  const groups = new Map<string, number[]>();
  for (const row of readCsvObjects('./results/benchmark.csv')) {
    if (row.benchmark !== benchmark) continue;
    groups.set(row.database, [...(groups.get(row.database) ?? []), Number(row.latency_ms)]);
  }
  return [...groups.entries()]
    .map(([label, values]) => ({ label, value: calculateStats(values).p95 }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function latestQps(concurrency: number): Array<{ label: string; value: number }> {
  const rows = readCsvObjects('./results/concurrent_qps.csv')
    .filter((row) => Number(row.concurrency) === concurrency)
    .map((row) => ({ label: row.database, value: Number(row.qps) }));
  const latest = new Map<string, number>();
  for (const row of rows) latest.set(row.label, row.value);
  return [...latest.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => a.label.localeCompare(b.label));
}

function barChart(title: string, unit: string, rows: Array<{ label: string; value: number }>): string {
  const width = 920;
  const height = 320;
  const margin = { top: 48, right: 24, bottom: 72, left: 72 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const max = Math.max(...rows.map((row) => row.value), 1);
  const barWidth = rows.length > 0 ? plotWidth / rows.length * 0.62 : 0;

  const bars = rows.map((row, index) => {
    const slot = plotWidth / rows.length;
    const x = margin.left + index * slot + (slot - barWidth) / 2;
    const barHeight = (row.value / max) * plotHeight;
    const y = margin.top + plotHeight - barHeight;
    const labelX = x + barWidth / 2;
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${barHeight.toFixed(1)}" fill="#2563eb"/>
      <text x="${labelX.toFixed(1)}" y="${(y - 8).toFixed(1)}" text-anchor="middle" font-size="13">${row.value.toFixed(2)} ${unit}</text>
      <text x="${labelX.toFixed(1)}" y="${height - 34}" text-anchor="middle" font-size="13">${escapeXml(row.label)}</text>`;
  }).join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#ffffff"/>
  <text x="${margin.left}" y="30" font-size="22" font-weight="700">${escapeXml(title)}</text>
  <line x1="${margin.left}" y1="${margin.top + plotHeight}" x2="${width - margin.right}" y2="${margin.top + plotHeight}" stroke="#111827"/>
  <line x1="${margin.left}" y1="${margin.top}" x2="${margin.left}" y2="${margin.top + plotHeight}" stroke="#111827"/>
  ${bars || `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-size="16">Run benchmarks to generate this chart.</text>`}
</svg>`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

mkdirSync('./results/charts', { recursive: true });
const charts = [
  ['traversal-3hop-p95.svg', barChart('3-hop traversal p95 latency', 'ms', groupedP95('3-hop'))],
  ['lookup-p95.svg', barChart('Point lookup p95 latency', 'ms', groupedP95('lookup'))],
  ['concurrency-40-qps.svg', barChart('Mixed workload throughput at 40 clients', 'QPS', latestQps(40))],
] as const;

for (const [name, svg] of charts) {
  writeFileSync(`./results/charts/${name}`, svg);
  console.log(`Wrote results/charts/${name}`);
}
