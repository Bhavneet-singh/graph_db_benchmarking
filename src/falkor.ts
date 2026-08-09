import { Socket } from 'node:net';
import { createReadStream, existsSync } from 'node:fs';
import { parse } from 'csv-parse';
import { benchmarkConfig, workloadConfig, type BenchmarkTarget } from './config';
import { appendCsvRows } from './csv';
import { calculateStats } from './stats';

class RespClient {
  private socket = new Socket();
  private buffer = Buffer.alloc(0);

  async connect(uri: string): Promise<void> {
    const parsed = new URL(uri);
    const port = Number(parsed.port || 6379);
    const host = parsed.hostname || 'localhost';
    await new Promise<void>((resolve, reject) => {
      this.socket.once('error', reject);
      this.socket.connect(port, host, () => {
        this.socket.off('error', reject);
        resolve();
      });
    });
    this.socket.on('data', (chunk) => {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      this.buffer = Buffer.concat([this.buffer, bytes]);
    });
  }

  async command(...parts: string[]): Promise<unknown> {
    const payload = `*${parts.length}\r\n${parts.map((part) => `$${Buffer.byteLength(part)}\r\n${part}\r\n`).join('')}`;
    this.socket.write(payload);
    return this.readResponse();
  }

  close(): void {
    this.socket.destroy();
  }

  private async readResponse(): Promise<unknown> {
    while (true) {
      const parsed = parseResp(this.buffer, 0);
      if (parsed) {
        this.buffer = this.buffer.subarray(parsed.offset);
        return parsed.value;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
}

function parseResp(buffer: Buffer, offset: number): { value: unknown; offset: number } | undefined {
  if (offset >= buffer.length) return undefined;
  const type = String.fromCharCode(buffer[offset]);
  const lineEnd = buffer.indexOf('\r\n', offset);
  if (lineEnd === -1) return undefined;
  const line = buffer.toString('utf8', offset + 1, lineEnd);
  const next = lineEnd + 2;

  if (type === '+') return { value: line, offset: next };
  if (type === '-') throw new Error(line);
  if (type === ':') return { value: Number(line), offset: next };
  if (type === '$') {
    const length = Number(line);
    if (length < 0) return { value: null, offset: next };
    const end = next + length;
    if (buffer.length < end + 2) return undefined;
    return { value: buffer.toString('utf8', next, end), offset: end + 2 };
  }
  if (type === '*') {
    const count = Number(line);
    if (count < 0) return { value: null, offset: next };
    const values: unknown[] = [];
    let cursor = next;
    for (let i = 0; i < count; i++) {
      const parsed = parseResp(buffer, cursor);
      if (!parsed) return undefined;
      values.push(parsed.value);
      cursor = parsed.offset;
    }
    return { value: values, offset: cursor };
  }

  throw new Error(`Unsupported RESP type: ${type}`);
}

async function createFalkorClient(target: BenchmarkTarget): Promise<RespClient> {
  const client = new RespClient();
  await client.connect(target.uri);
  if (target.pass) {
    if (target.user) {
      await client.command('AUTH', target.user, target.pass);
    } else {
      await client.command('AUTH', target.pass);
    }
  }
  await client.command('GRAPH.CONFIG', 'SET', 'MAX_QUEUED_QUERIES', '5000').catch(() => undefined);
  return client;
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

function cypherValue(value: number | string | null): string {
  if (value === null) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function cypherMap(row: Record<string, number | string | null>): string {
  return `{${Object.entries(row).map(([key, value]) => `${key}: ${cypherValue(value)}`).join(', ')}}`;
}

async function graphQuery(client: RespClient, target: BenchmarkTarget, query: string): Promise<unknown> {
  return client.command('GRAPH.QUERY', target.database ?? 'graph_benchmark', query, '--compact');
}

function firstNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstNumber(item);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

async function falkorInsertBatches(
  client: RespClient,
  target: BenchmarkTarget,
  filePath: string,
  queryForRows: (rows: string) => string,
  mapRow: (row: Record<string, string>) => Record<string, number | string | null> | undefined,
  batchSize: number
): Promise<number> {
  let inserted = 0;
  let batch: string[] = [];
  for await (const row of streamCsv(filePath)) {
    const mapped = mapRow(row);
    if (!mapped) continue;
    batch.push(cypherMap(mapped));
    if (batch.length >= batchSize) {
      await graphQuery(client, target, queryForRows(`[${batch.join(', ')}]`));
      inserted += batch.length;
      batch = [];
    }
  }

  if (batch.length > 0) {
    await graphQuery(client, target, queryForRows(`[${batch.join(', ')}]`));
    inserted += batch.length;
  }

  return inserted;
}

export async function loadFalkorDataset(target: BenchmarkTarget, nodesFilePath: string, relationsFilePath: string, batchSize: number): Promise<void> {
  const client = await createFalkorClient(target);
  const startTime = performance.now();

  try {
    await graphQuery(client, target, 'MATCH (n) DETACH DELETE n').catch(() => undefined);
    await graphQuery(client, target, 'CREATE INDEX FOR (u:User) ON (u.id)').catch(() => undefined);

    let t = performance.now();
    const nodes = await falkorInsertBatches(
      client,
      target,
      nodesFilePath,
      (rows) => `CYPHER rows=${rows} UNWIND $rows AS row CREATE (:User {id: row.id, age: row.age, gender: row.gender, region: row.region, registration: row.registration, last_login: row.last_login})`,
      (row) => {
        const id = nullableInt(row.user_id);
        if (id === null) return undefined;
        return {
          id,
          age: nullableInt(row.age ?? row.AGE),
          gender: nullableString(row.gender),
          region: nullableString(row.region),
          registration: nullableString(row.registration),
          last_login: nullableString(row.last_login),
        };
      },
      Math.min(batchSize, 1000)
    );
    const nodeTimeSec = (performance.now() - t) / 1000;
    const nodeRate = Math.round(nodes / Math.max(nodeTimeSec, 0.001));

    t = performance.now();
    const edges = await falkorInsertBatches(
      client,
      target,
      relationsFilePath,
      (rows) => `CYPHER rows=${rows} UNWIND $rows AS row MATCH (a:User {id: row.source}), (b:User {id: row.target}) CREATE (a)-[:FRIENDS]->(b)`,
      (row) => {
        const source = nullableInt(row.source);
        const targetId = nullableInt(row.target);
        if (source === null || targetId === null) return undefined;
        return { source, target: targetId };
      },
      Math.min(batchSize, 1000)
    );
    const edgeTimeSec = (performance.now() - t) / 1000;
    const edgeRate = Math.round(edges / Math.max(edgeTimeSec, 0.001));
    const totalSec = (performance.now() - startTime) / 1000;

    appendCsvRows(
      './results/load.csv',
      'database,nodes_loaded,relationships_loaded,node_ingest_per_sec,relationship_ingest_per_sec,total_load_time_sec',
      [[target.name, nodes, edges, nodeRate, edgeRate, totalSec.toFixed(3)]]
    );
    console.log(`Loaded ${nodes.toLocaleString()} FalkorDB nodes and ${edges.toLocaleString()} edges in ${totalSec.toFixed(2)}s`);
  } finally {
    client.close();
  }
}

async function measure(client: RespClient, target: BenchmarkTarget, query: () => string, iterations: number): Promise<number[]> {
  const latencies: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    await graphQuery(client, target, query());
    latencies.push(performance.now() - start);
  }
  return latencies;
}

function randomId(maxId = 500000): number {
  return Math.floor(Math.random() * maxId) + 1;
}

function logStats(label: string, latencies: number[]): void {
  const stats = calculateStats(latencies);
  console.log(`${label} | n: ${stats.count} | p50: ${stats.p50.toFixed(2)}ms | p95: ${stats.p95.toFixed(2)}ms`);
}

export async function runFalkorBenchmark(target: BenchmarkTarget): Promise<void> {
  const client = await createFalkorClient(target);
  const rows: Array<Array<number | string>> = [];

  try {
    const coldStartBegin = performance.now();
    await graphQuery(client, target, 'MATCH (n:User) RETURN n LIMIT 1');
    const coldStartMs = performance.now() - coldStartBegin;
    rows.push([target.name, 'cold_start', 0, coldStartMs]);
    console.log(`Cold Start Latency: ${coldStartMs.toFixed(2)}ms`);

    for (let i = 0; i < benchmarkConfig.warmupRuns; i++) {
      await graphQuery(client, target, 'MATCH (n) RETURN n LIMIT 1');
    }

    const userCount = firstNumber(await graphQuery(client, target, 'MATCH (n:User) RETURN count(n)')) ?? 0;
    if (userCount === 0) {
      throw new Error('No :User nodes found - load data first (LOAD_DATA=true)');
    }

    const maxId = firstNumber(await graphQuery(client, target, 'MATCH (n:User) RETURN max(n.id)')) ?? 500000;

    for (const depth of workloadConfig.hopDepths) {
      const benchmark = `${depth}-hop`;
      const latencies = await measure(
        client,
        target,
        () => `MATCH (a:User {id: ${randomId(maxId)}})-[:FRIENDS*${depth}..${depth}]->(b:User) RETURN count(b)`,
        benchmarkConfig.iterations
      );
      logStats(benchmark, latencies);
      latencies.forEach((latency, index) => rows.push([target.name, benchmark, index, latency]));
    }

    const lookups = await measure(
      client,
      target,
      () => `MATCH (n:User {id: ${randomId(maxId)}}) RETURN n.age, n.region`,
      benchmarkConfig.iterations
    );
    logStats('lookup', lookups);
    lookups.forEach((latency, index) => rows.push([target.name, 'lookup', index, latency]));

    const aggregations = await measure(
      client,
      target,
      () => `MATCH (u:User {id: ${randomId(maxId)}})-[:FRIENDS]->(f) RETURN count(f)`,
      benchmarkConfig.iterations
    );
    logStats('aggregation', aggregations);
    aggregations.forEach((latency, index) => rows.push([target.name, 'aggregation', index, latency]));

    appendCsvRows('./results/benchmark.csv', 'database,benchmark,iteration,latency_ms', rows);
  } finally {
    client.close();
  }
}

export async function runFalkorConcurrent(target: BenchmarkTarget, concurrencyLevels: number[] = [1, 10, 40]): Promise<void> {
  const rows: Array<Array<number | string>> = [];
  const qpsRows: Array<Array<number | string>> = [];
  const durationMs = benchmarkConfig.concurrencyDurationSec * 1000;
  const failureRows: Array<Array<number | string>> = [];

  for (const concurrency of concurrencyLevels) {
    const levelStarted = performance.now();
    let totalQueries = 0;
    let sampleIndex = 0;

    const runClient = async () => {
      const client = await createFalkorClient(target);
      try {
        while (performance.now() - levelStarted < durationMs) {
          const start = performance.now();
          await graphQuery(client, target, 'MATCH (n:User) RETURN n LIMIT 10');
          await graphQuery(client, target, `MATCH (n:User {id: ${randomId()}}) RETURN n.age, n.region`);
          await graphQuery(client, target, 'CREATE (n:Tmp {val: rand()}) DELETE n');
          const latencyMs = performance.now() - start;
          rows.push([target.name, `mixed_c${concurrency}`, sampleIndex++, latencyMs]);
          totalQueries += 3;
        }
      } finally {
        client.close();
      }
    };

    const started = performance.now();
    try {
      await Promise.all(Array.from({ length: concurrency }, () => runClient()));
      const elapsedSec = (performance.now() - started) / 1000;
      const qps = totalQueries / Math.max(elapsedSec, 0.001);
      qpsRows.push([target.name, concurrency, qps.toFixed(2), totalQueries, elapsedSec.toFixed(3), benchmarkConfig.concurrencyDurationSec]);
      console.log(`Mixed Workload (${concurrency} clients): ${qps.toFixed(2)} QPS`);
    } catch (err: any) {
      const message = err?.message ?? String(err);
      failureRows.push([target.name, `mixed_c${concurrency}`, message]);
      console.log(`[WARN] Mixed Workload (${concurrency} clients) failed: ${message.slice(0, 120)}`);
    }
  }

  appendCsvRows('./results/concurrent.csv', 'database,benchmark,iteration,latency_ms', rows);
  appendCsvRows('./results/concurrent_qps.csv', 'database,concurrency,qps,total_queries,elapsed_sec,duration_sec', qpsRows);
  appendCsvRows('./results/failures.csv', 'database,stage,error', failureRows);
}

export async function hasFalkorData(target: BenchmarkTarget): Promise<boolean> {
  try {
    const client = await createFalkorClient(target);
    try {
      const countRes = await graphQuery(client, target, 'MATCH (n:User) RETURN count(n)');
      const count = firstNumber(countRes) ?? 0;
      return count > 0;
    } finally {
      client.close();
    }
  } catch {
    return false;
  }
}
