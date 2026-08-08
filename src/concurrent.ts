import neo4j from 'neo4j-driver';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { workloadConfig } from './config';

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

  try {
    for (const concurrency of concurrencyLevels) {
      const runClient = async (): Promise<{ queries: number; latencyMs: number }> => {
        const session = driver.session();
        const start = performance.now();
        try {
          await session.run('MATCH (n) RETURN n LIMIT 10');
          await session.run('MATCH (n:User {id: $id}) RETURN n', { id: Math.floor(Math.random() * 1000) + 1 });
          await session.run('CREATE (n:Tmp {val: rand()}) DELETE n');
          return { queries: 3, latencyMs: performance.now() - start };
        } finally {
          await session.close();
        }
      };

      const t = performance.now();
      const results = await Promise.all(Array.from({ length: concurrency }, () => runClient()));
      const elapsedSec = (performance.now() - t) / 1000;
      const totalQueries = results.reduce((sum, r) => sum + r.queries, 0);
      const qps = totalQueries / Math.max(elapsedSec, 0.001);
      qpsSummary[concurrency] = parseFloat(qps.toFixed(2));

      console.log(
        `Mixed Workload (${concurrency.toString().padStart(2)} clients): ${qps.toFixed(2).padStart(8)} QPS ` +
        `(${totalQueries} queries in ${elapsedSec.toFixed(2)}s)`
      );

      results.forEach((r, i) =>
        allRows.push({ database: dbName, benchmark: `mixed_c${concurrency}`, iteration: i, latencyMs: r.latencyMs })
      );
    }

    const csvPath = './results/concurrent.csv';
    mkdirSync(dirname(csvPath), { recursive: true });
    if (!existsSync(csvPath)) {
      writeFileSync(csvPath, 'database,benchmark,iteration,latency_ms\n');
    }
    const lines = allRows.map((r) => [r.database, r.benchmark, r.iteration, r.latencyMs].join(','));
    appendFileSync(csvPath, lines.join('\n') + '\n');
    console.log(`Saved ./results/concurrent.csv (${allRows.length} rows)`);
    return qpsSummary;
  } finally {
    await driver.close();
  }
}
