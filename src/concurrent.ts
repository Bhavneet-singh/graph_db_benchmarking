import neo4j from 'neo4j-driver';
import { benchmarkConfig } from './config';
import { appendCsvRows } from './csv';

export async function runConcurrentWorkload(
  uri: string,
  user: string,
  pass: string,
  dbName: string,
  concurrencyLevels: number[] = [1, 10, 40]
): Promise<Record<number, number>> {
  const driver = neo4j.driver(uri, neo4j.auth.basic(user, pass));
  const qpsSummary: Record<number, number> = {};
  const allRows: { database: string; benchmark: string; iteration: number; latencyMs: number }[] = [];
  const qpsRows: Array<Array<number | string>> = [];
  const durationMs = benchmarkConfig.concurrencyDurationSec * 1000;

  try {
    for (const concurrency of concurrencyLevels) {
      const levelStarted = performance.now();
      let totalQueries = 0;
      let sampleIndex = 0;

      const runClient = async (): Promise<void> => {
        const session = driver.session();
        try {
          while (performance.now() - levelStarted < durationMs) {
            const start = performance.now();
            await session.run('MATCH (n:User) RETURN n LIMIT 10');
            await session.run('MATCH (n:User {id: $id}) RETURN n.age AS age, n.region AS region', { id: Math.floor(Math.random() * 500000) + 1 });
            await session.run('CREATE (n:Tmp {val: rand()}) DELETE n');
            const latencyMs = performance.now() - start;
            const iteration = sampleIndex++;
            totalQueries += 3;
            allRows.push({ database: dbName, benchmark: `mixed_c${concurrency}`, iteration, latencyMs });
          }
        } finally {
          await session.close();
        }
      };

      const t = performance.now();
      await Promise.all(Array.from({ length: concurrency }, () => runClient()));
      const elapsedSec = (performance.now() - t) / 1000;
      const qps = totalQueries / Math.max(elapsedSec, 0.001);
      qpsSummary[concurrency] = parseFloat(qps.toFixed(2));
      qpsRows.push([dbName, concurrency, qps.toFixed(2), totalQueries, elapsedSec.toFixed(3), benchmarkConfig.concurrencyDurationSec]);

      console.log(
        `Mixed Workload (${concurrency.toString().padStart(2)} clients): ${qps.toFixed(2).padStart(8)} QPS ` +
        `(${totalQueries} queries in ${elapsedSec.toFixed(2)}s)`
      );
    }

    appendCsvRows(
      './results/concurrent.csv',
      'database,benchmark,iteration,latency_ms',
      allRows.map((r) => [r.database, r.benchmark, r.iteration, r.latencyMs])
    );
    appendCsvRows(
      './results/concurrent_qps.csv',
      'database,concurrency,qps,total_queries,elapsed_sec,duration_sec',
      qpsRows
    );
    console.log(`Saved ./results/concurrent.csv (${allRows.length} rows)`);
    return qpsSummary;
  } finally {
    await driver.close();
  }
}
