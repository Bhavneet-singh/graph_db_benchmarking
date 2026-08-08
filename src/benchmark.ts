import neo4j from 'neo4j-driver';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { benchmarkConfig, workloadConfig } from './config';
import { calculateStats } from './stats';

const toJsNumber = (value: any): number => (typeof value === 'number' ? value : value.toNumber());

function formatStats(label: string, s: any): string {
  return (
    `${label} | n: ${s.count} | mean: ${s.mean.toFixed(2)}ms | median: ${s.median.toFixed(2)}ms | ` +
    `min: ${s.min.toFixed(2)}ms | max: ${s.max.toFixed(2)}ms | p50: ${s.p50.toFixed(2)}ms | p95: ${s.p95.toFixed(2)}ms`
  );
}

async function measure(
  session: any,
  query: string,
  iterations: number,
  params: () => any
): Promise<number[]> {
  const latencies: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    await session.run(query, params());
    latencies.push(performance.now() - start);
  }
  return latencies;
}

function saveCsv(filePath: string, rows: { database: string; benchmark: string; iteration: number; latencyMs: number }[]): void {
  if (rows.length === 0) return;
  const absPath = resolve(filePath);
  mkdirSync(dirname(absPath), { recursive: true });
  if (!existsSync(absPath)) {
    writeFileSync(absPath, 'database,benchmark,iteration,latency_ms\n');
  }
  const lines = rows.map((r) => [r.database, r.benchmark, r.iteration, r.latencyMs].join(','));
  appendFileSync(absPath, lines.join('\n') + '\n');
}

export async function runHopBenchmark(uri: string, user: string, pass: string, dbName: string) {
  const { iterations, warmupRuns } = benchmarkConfig;
  const { hopDepths } = workloadConfig;

  const driver = neo4j.driver(uri, neo4j.auth.basic(user, pass), {
    connectionTimeout: 10000,
    maxConnectionLifetime: 60000,
    maxTransactionRetryTime: 5000,
  });
  const session = driver.session();

  try {
    let t = performance.now();
    await driver.verifyConnectivity();
    console.log(`Connected in ${((performance.now() - t) / 1000).toFixed(2)}s`);

    // --- COLD START LATENCY ---
    const coldStartBegin = performance.now();
    await session.run('MATCH (n:User) RETURN n LIMIT 1');
    const coldStartMs = performance.now() - coldStartBegin;
    console.log(`Cold Start Latency: ${coldStartMs.toFixed(2)}ms`);

    // --- WARM UP ---
    for (let i = 0; i < warmupRuns; i++) {
      await session.run('MATCH (n) RETURN n LIMIT 1');
    }
    console.log(`Warmup done (${warmupRuns} runs)`);

    // Fast ID range detection: ORDER BY is much faster than max(toInteger()) on large datasets
    let maxId = 500000;
    try {
      const idResult = await session.run('MATCH (n:User) RETURN n.id AS id ORDER BY toInteger(n.id) DESC LIMIT 1');
      if (idResult.records.length > 0) {
        const rawId = idResult.records[0].get('id');
        const parsed = typeof rawId === 'number' ? rawId : parseInt(String(rawId), 10);
        if (!isNaN(parsed) && parsed > 0) maxId = parsed;
      } else {
        throw new Error('No :User nodes found — load data first (LOAD_DATA=true)');
      }
    } catch (e: any) {
      if (e.message.includes('No :User nodes')) throw e;
      // fallback: use default range of 500000
      console.log(`  [WARN] ID range query failed, using default 500000: ${e.message.slice(0, 80)}`);
    }
    console.log(`Lookup range: 1..${maxId}`);

    const rows: { database: string; benchmark: string; iteration: number; latencyMs: number }[] = [];
    const resultsSummary: Record<string, any> = { coldStartMs };

    // --- HOPS (with Random Start Nodes) ---
    for (const depth of hopDepths) {
      const label = `${depth}-hop`;
      const latencies = await measure(
        session,
        `MATCH (a:User {id: $startId})-[:FRIENDS*${depth}..${depth}]->(b:User) RETURN b LIMIT 10`,
        iterations,
        () => ({ startId: Math.floor(Math.random() * maxId) + 1 })
      );
      const stats = calculateStats(latencies);
      console.log(formatStats(label.padEnd(11), stats));
      latencies.forEach((latencyMs: number, i: number) => rows.push({ database: dbName, benchmark: label, iteration: i, latencyMs }));
      resultsSummary[label] = stats;
    }

    // --- POINT LOOKUP ---
    const lookups = await measure(
      session,
      'MATCH (n:User {id: $id}) RETURN n',
      iterations,
      () => ({ id: Math.floor(Math.random() * maxId) + 1 })
    );
    const lookupStats = calculateStats(lookups);
    console.log(formatStats('Lookup     ', lookupStats));
    lookups.forEach((latencyMs: number, i: number) => rows.push({ database: dbName, benchmark: 'lookup', iteration: i, latencyMs }));
    resultsSummary['lookup'] = lookupStats;

    // --- AGGREGATION BENCHMARK (Count / Group-by) ---
    const aggregations = await measure(
      session,
      'MATCH (u:User {id: $startId})-[:FRIENDS]->(f) RETURN u.id AS user_id, COUNT(f) AS friend_count',
      iterations,
      () => ({ startId: Math.floor(Math.random() * maxId) + 1 })
    );
    const aggStats = calculateStats(aggregations);
    console.log(formatStats('Aggregation', aggStats));
    aggregations.forEach((latencyMs: number, i: number) => rows.push({ database: dbName, benchmark: 'aggregation', iteration: i, latencyMs }));
    resultsSummary['aggregation'] = aggStats;

    saveCsv('./results/benchmark.csv', rows);
    console.log(`Saved ./results/benchmark.csv (${rows.length} rows)`);

    return resultsSummary;
  } finally {
    await session.close();
    await driver.close();
  }
}
