import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { calculateStats } from './src/stats';
import { configuredTargets } from './src/config';

interface LatencyRow {
  database: string;
  benchmark: string;
  iteration: number;
  latency_ms: number;
}

interface QpsRow {
  database: string;
  concurrency: number;
  qps: number;
}

interface LoadRow {
  database: string;
  nodes_loaded: number;
  relationships_loaded: number;
  node_ingest_per_sec: number;
  relationship_ingest_per_sec: number;
  total_load_time_sec: number;
}

interface FailureRow {
  database: string;
  stage: string;
  error: string;
}

interface FootprintRow {
  database: string;
  cpu_limit: string;
  memory_limit: string;
  storage_limit: string;
  observed_memory: string;
  observed_storage: string;
}

function readCsvObjects(filePath: string): Record<string, string>[] {
  if (!existsSync(filePath)) return [];
  const text = readFileSync(filePath, 'utf8').trim();
  if (!text) return [];

  const [headerLine, ...lines] = text.split(/\r?\n/);
  const headers = parseCsvLine(headerLine);
  return lines.filter(Boolean).map((line) => {
    const cells = parseCsvLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']));
  });
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"' && line[i + 1] === '"') {
      current += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }

  cells.push(current);
  return cells;
}

function num(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    groups.set(k, [...(groups.get(k) ?? []), item]);
  }
  return groups;
}

function formatMs(stats: ReturnType<typeof calculateStats> | undefined): string {
  if (!stats || stats.count === 0) return 'TODO';
  return `${stats.p50.toFixed(2)} / ${stats.p95.toFixed(2)}`;
}

function latestLoad(rows: LoadRow[], database: string): LoadRow | undefined {
  return rows.filter((row) => row.database === database).at(-1);
}

function qpsSummary(rows: QpsRow[], database: string): string {
  const values = rows
    .filter((row) => row.database === database)
    .sort((a, b) => a.concurrency - b.concurrency)
    .map((row) => `${row.concurrency}: ${row.qps.toFixed(2)}`);
  return values.length > 0 ? values.join(' / ') : 'TODO';
}

function footprintSummary(rows: FootprintRow[], database: string): string {
  const row = rows.find((item) => item.database === database);
  if (!row) return 'TODO';
  return `${row.observed_memory} / ${row.observed_storage}`;
}

const latencyRows: LatencyRow[] = readCsvObjects('./results/benchmark.csv').map((row) => ({
  database: row.database,
  benchmark: row.benchmark,
  iteration: num(row.iteration),
  latency_ms: num(row.latency_ms),
}));

const qpsRows: QpsRow[] = readCsvObjects('./results/concurrent_qps.csv').map((row) => ({
  database: row.database,
  concurrency: num(row.concurrency),
  qps: num(row.qps),
}));

const loadRows: LoadRow[] = readCsvObjects('./results/load.csv').map((row) => ({
  database: row.database,
  nodes_loaded: num(row.nodes_loaded),
  relationships_loaded: num(row.relationships_loaded),
  node_ingest_per_sec: num(row.node_ingest_per_sec),
  relationship_ingest_per_sec: num(row.relationship_ingest_per_sec),
  total_load_time_sec: num(row.total_load_time_sec),
}));

const failureRows: FailureRow[] = readCsvObjects('./results/failures.csv').map((row) => ({
  database: row.database,
  stage: row.stage,
  error: row.error,
}));

const footprintRows: FootprintRow[] = readCsvObjects('./results/footprint.csv').map((row) => ({
  database: row.database,
  cpu_limit: row.cpu_limit,
  memory_limit: row.memory_limit,
  storage_limit: row.storage_limit,
  observed_memory: row.observed_memory,
  observed_storage: row.observed_storage,
}));

const databases = Array.from(new Set([
  ...configuredTargets.map((target) => target.name),
  ...latencyRows.map((row) => row.database),
  ...qpsRows.map((row) => row.database),
  ...loadRows.map((row) => row.database),
  ...footprintRows.map((row) => row.database),
])).sort();

const latencyStats = new Map<string, ReturnType<typeof calculateStats>>();
for (const [key, rows] of groupBy(latencyRows, (row) => `${row.database}::${row.benchmark}`)) {
  latencyStats.set(key, calculateStats(rows.map((row) => row.latency_ms)));
}

const tableRows: string[] = [];
tableRows.push('| Category | Metric | ' + databases.join(' | ') + ' |');
tableRows.push('| --- | --- | ' + databases.map(() => '---:').join(' | ') + ' |');

function addRow(category: string, metric: string, values: string[]): void {
  tableRows.push(`| ${category} | ${metric} | ${values.join(' | ')} |`);
}

addRow('Data loading', 'Nodes/sec', databases.map((db) => latestLoad(loadRows, db)?.node_ingest_per_sec.toFixed(0) ?? 'TODO'));
addRow('Data loading', 'Relationships/sec', databases.map((db) => latestLoad(loadRows, db)?.relationship_ingest_per_sec.toFixed(0) ?? 'TODO'));
addRow('Data loading', 'Total load sec', databases.map((db) => latestLoad(loadRows, db)?.total_load_time_sec.toFixed(2) ?? 'TODO'));
for (const benchmark of ['cold_start', '1-hop', '2-hop', '3-hop', 'lookup', 'aggregation']) {
  addRow('Latency', `${benchmark} p50 / p95 ms`, databases.map((db) => formatMs(latencyStats.get(`${db}::${benchmark}`))));
}
addRow('Mixed workload', 'QPS by concurrency', databases.map((db) => qpsSummary(qpsRows, db)));
addRow('Footprint', 'Observed memory / storage', databases.map((db) => footprintSummary(footprintRows, db)));

const markdown = [
  '# Benchmark Summary',
  '',
  databases.length === 0
    ? 'No benchmark rows found yet. Run the benchmark before using this summary in the README.'
    : `Generated from raw CSV files for ${databases.length} database(s).`,
  '',
  ...tableRows,
  '',
  '## Failed Or Skipped Runs',
  '',
  failureRows.length === 0
    ? 'No failures recorded.'
    : failureRows.map((row) => `- ${row.database} (${row.stage}): ${row.error}`).join('\n'),
  '',
].join('\n');

mkdirSync(dirname('./results/summary.md'), { recursive: true });
writeFileSync('./results/summary.md', markdown);
console.log(markdown);
