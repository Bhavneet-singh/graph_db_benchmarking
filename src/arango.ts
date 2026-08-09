import { createReadStream, existsSync } from 'node:fs';
import { parse } from 'csv-parse';
import { benchmarkConfig, workloadConfig, type BenchmarkTarget } from './config';
import { appendCsvRows } from './csv';
import { calculateStats } from './stats';

interface ArangoClient {
  query<T = unknown>(query: string, bindVars?: Record<string, unknown>): Promise<T[]>;
  request<T = unknown>(path: string, init?: RequestInit, dbScoped?: boolean): Promise<T>;
}

function authHeader(user: string, pass: string): string {
  return `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
}

function createClient(target: BenchmarkTarget): ArangoClient {
  const base = target.uri.replace(/\/$/, '');
  const database = target.database ?? 'graph_benchmark';
  const headers = {
    Authorization: authHeader(target.user, target.pass),
    'Content-Type': 'application/json',
  };

  async function request<T = unknown>(path: string, init: RequestInit = {}, dbScoped = true): Promise<T> {
    const prefix = dbScoped ? `/_db/${encodeURIComponent(database)}` : '';
    const res = await fetch(`${base}${prefix}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers ?? {}) },
    });
    const text = await res.text();
    const body = text ? JSON.parse(text) : {};
    if (!res.ok && !body.errorNum?.toString().startsWith('12')) {
      throw new Error(`ArangoDB ${res.status}: ${body.errorMessage ?? text}`);
    }
    return body as T;
  }

  async function query<T = unknown>(queryText: string, bindVars: Record<string, unknown> = {}): Promise<T[]> {
    const body = await request<{ result?: T[] }>('/_api/cursor', {
      method: 'POST',
      body: JSON.stringify({ query: queryText, bindVars, batchSize: 1000 }),
    });
    return body.result ?? [];
  }

  return { request, query };
}

function streamCsv(filePath: string) {
  if (!existsSync(filePath)) throw new Error(`CSV file not found: ${filePath}`);
  const parser = parse({ columns: true, trim: true, skip_empty_lines: true, relax_column_count: true, relax_quotes: true });
  createReadStream(filePath, { encoding: 'utf8' }).pipe(parser);
  return parser;
}

function nullableInt(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function nullableString(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function postImport(client: ArangoClient, collection: string, docs: unknown[]): Promise<void> {
  if (docs.length === 0) return;
  await client.request(`/_api/import?collection=${collection}&type=array&complete=true`, {
    method: 'POST',
    body: JSON.stringify(docs),
  });
}

async function ensureArangoSchema(target: BenchmarkTarget, reset: boolean): Promise<ArangoClient> {
  const client = createClient(target);
  const db = target.database ?? 'graph_benchmark';
  await client.request('/_api/database', { method: 'POST', body: JSON.stringify({ name: db }) }, false).catch(() => undefined);

  await client.request('/_api/collection', { method: 'POST', body: JSON.stringify({ name: 'Users', type: 2 }) }).catch(() => undefined);
  await client.request('/_api/collection', { method: 'POST', body: JSON.stringify({ name: 'Friends', type: 3 }) }).catch(() => undefined);
  await client.request('/_api/collection', { method: 'POST', body: JSON.stringify({ name: 'Tmp', type: 2 }) }).catch(() => undefined);
  await client.request('/_api/index?collection=Users', {
    method: 'POST',
    body: JSON.stringify({ type: 'persistent', fields: ['id'], unique: true }),
  }).catch(() => undefined);

  if (reset) {
    await client.request('/_api/collection/Friends/truncate', { method: 'PUT' });
    await client.request('/_api/collection/Users/truncate', { method: 'PUT' });
    await client.request('/_api/collection/Tmp/truncate', { method: 'PUT' });
  }

  return client;
}

export async function loadArangoDataset(target: BenchmarkTarget, nodesFilePath: string, relationsFilePath: string, batchSize: number) {
  const client = await ensureArangoSchema(target, true);
  const startTime = performance.now();

  let batch: unknown[] = [];
  let nodes = 0;
  let t = performance.now();
  for await (const row of streamCsv(nodesFilePath)) {
    const id = nullableInt(row.user_id);
    if (id === null) continue;

    batch.push({
      _key: String(id),
      id,
      age: nullableInt(row.age ?? row.AGE),
      gender: nullableString(row.gender),
      region: nullableString(row.region),
      registration: nullableString(row.registration),
      last_login: nullableString(row.last_login),
    });

    if (batch.length >= batchSize) {
      await postImport(client, 'Users', batch);
      nodes += batch.length;
      batch = [];
    }
  }
  await postImport(client, 'Users', batch);
  nodes += batch.length;
  const nodeTimeSec = (performance.now() - t) / 1000;
  const nodeRate = Math.round(nodes / Math.max(nodeTimeSec, 0.001));

  batch = [];
  let edges = 0;
  t = performance.now();
  for await (const row of streamCsv(relationsFilePath)) {
    const source = nullableInt(row.source);
    const targetId = nullableInt(row.target);
    if (source === null || targetId === null) continue;

    batch.push({
      source,
      target: targetId,
      _from: `Users/${source}`,
      _to: `Users/${targetId}`,
    });

    if (batch.length >= batchSize) {
      await postImport(client, 'Friends', batch);
      edges += batch.length;
      batch = [];
    }
  }
  await postImport(client, 'Friends', batch);
  edges += batch.length;
  const edgeTimeSec = (performance.now() - t) / 1000;
  const edgeRate = Math.round(edges / Math.max(edgeTimeSec, 0.001));

  const totalSec = (performance.now() - startTime) / 1000;
  appendCsvRows(
    './results/load.csv',
    'database,nodes_loaded,relationships_loaded,node_ingest_per_sec,relationship_ingest_per_sec,total_load_time_sec',
    [[target.name, nodes, edges, nodeRate, edgeRate, totalSec.toFixed(3)]]
  );

  console.log(`Loaded ${nodes.toLocaleString()} ArangoDB nodes and ${edges.toLocaleString()} edges in ${totalSec.toFixed(2)}s`);
}

async function measure(client: ArangoClient, query: string, iterations: number, bindVars: () => Record<string, unknown>): Promise<number[]> {
  const latencies: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    await client.query(query, bindVars());
    latencies.push(performance.now() - start);
  }
  return latencies;
}

function randomId(maxId: number): number {
  return Math.floor(Math.random() * maxId) + 1;
}

function logStats(label: string, latencies: number[]): void {
  const stats = calculateStats(latencies);
  console.log(`${label} | n: ${stats.count} | p50: ${stats.p50.toFixed(2)}ms | p95: ${stats.p95.toFixed(2)}ms`);
}

export async function runArangoBenchmark(target: BenchmarkTarget): Promise<void> {
  const client = await ensureArangoSchema(target, false);
  const rows: Array<Array<number | string>> = [];

  const coldStartBegin = performance.now();
  await client.query('FOR u IN Users LIMIT 1 RETURN u');
  const coldStartMs = performance.now() - coldStartBegin;
  rows.push([target.name, 'cold_start', 0, coldStartMs]);
  console.log(`Cold Start Latency: ${coldStartMs.toFixed(2)}ms`);

  for (let i = 0; i < benchmarkConfig.warmupRuns; i++) {
    await client.query('FOR u IN Users LIMIT 1 RETURN u');
  }

  const userCountRows = await client.query<number>('FOR u IN Users COLLECT WITH COUNT INTO c RETURN c');
  const userCount = userCountRows[0] ?? 0;
  if (userCount === 0) {
    throw new Error('No Users documents found - load data first (LOAD_DATA=true)');
  }

  const maxRows = await client.query<number>('FOR u IN Users SORT u.id DESC LIMIT 1 RETURN u.id');
  const maxId = maxRows[0];
  if (!maxId) {
    throw new Error('No numeric Users.id values found - reload dataset before benchmarking');
  }
  for (const depth of workloadConfig.hopDepths) {
    const benchmark = `${depth}-hop`;
    const latencies = await measure(
      client,
      `FOR v IN ${depth}..${depth} OUTBOUND CONCAT('Users/', TO_STRING(@startId)) Friends COLLECT WITH COUNT INTO c RETURN c`,
      benchmarkConfig.iterations,
      () => ({ startId: randomId(maxId) })
    );
    logStats(benchmark, latencies);
    latencies.forEach((latency, index) => rows.push([target.name, benchmark, index, latency]));
  }

  const lookups = await measure(
    client,
    'FOR u IN Users FILTER u.id == @id LIMIT 1 RETURN {age: u.age, region: u.region}',
    benchmarkConfig.iterations,
    () => ({ id: randomId(maxId) })
  );
  logStats('lookup', lookups);
  lookups.forEach((latency, index) => rows.push([target.name, 'lookup', index, latency]));

  const aggregations = await measure(
    client,
    "FOR v IN 1..1 OUTBOUND CONCAT('Users/', TO_STRING(@startId)) Friends COLLECT WITH COUNT INTO c RETURN c",
    benchmarkConfig.iterations,
    () => ({ startId: randomId(maxId) })
  );
  logStats('aggregation', aggregations);
  aggregations.forEach((latency, index) => rows.push([target.name, 'aggregation', index, latency]));

  appendCsvRows('./results/benchmark.csv', 'database,benchmark,iteration,latency_ms', rows);
}

export async function runArangoConcurrent(target: BenchmarkTarget, concurrencyLevels: number[] = [1, 10, 40]): Promise<void> {
  const client = await ensureArangoSchema(target, false);
  const rows: Array<Array<number | string>> = [];
  const qpsRows: Array<Array<number | string>> = [];
  const durationMs = benchmarkConfig.concurrencyDurationSec * 1000;

  for (const concurrency of concurrencyLevels) {
    const levelStarted = performance.now();
    let totalQueries = 0;
    let sampleIndex = 0;

    const runClient = async () => {
      while (performance.now() - levelStarted < durationMs) {
        const start = performance.now();
        await client.query('FOR u IN Users LIMIT 10 RETURN u');
        await client.query('FOR u IN Users FILTER u.id == @id LIMIT 1 RETURN u', { id: randomId(500000) });
        await client.query('INSERT {val: RAND()} INTO Tmp');
        const latencyMs = performance.now() - start;
        rows.push([target.name, `mixed_c${concurrency}`, sampleIndex++, latencyMs]);
        totalQueries += 3;
      }
    };

    const started = performance.now();
    await Promise.all(Array.from({ length: concurrency }, () => runClient()));
    const elapsedSec = (performance.now() - started) / 1000;
    const qps = totalQueries / Math.max(elapsedSec, 0.001);
    qpsRows.push([target.name, concurrency, qps.toFixed(2), totalQueries, elapsedSec.toFixed(3), benchmarkConfig.concurrencyDurationSec]);
    console.log(`Mixed Workload (${concurrency} clients): ${qps.toFixed(2)} QPS`);
  }

  appendCsvRows('./results/concurrent.csv', 'database,benchmark,iteration,latency_ms', rows);
  appendCsvRows('./results/concurrent_qps.csv', 'database,concurrency,qps,total_queries,elapsed_sec,duration_sec', qpsRows);
}

export async function hasArangoData(target: BenchmarkTarget): Promise<boolean> {
  try {
    const client = createClient(target);
    const res = await client.query<number>('FOR u IN Users LIMIT 1 RETURN 1');
    return res.length > 0;
  } catch {
    return false;
  }
}
