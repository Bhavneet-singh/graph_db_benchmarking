import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { config, benchmarkConfig } from './config';
import { loadDataset } from './loader';
import { runHopBenchmark } from './benchmark';
import { runConcurrentWorkload } from './concurrent';

function resetResultsCsv() {
  const header = 'database,benchmark,iteration,latency_ms\n';
  const benchPath = './results/benchmark.csv';
  const concPath = './results/concurrent.csv';

  mkdirSync(dirname(benchPath), { recursive: true });
  mkdirSync(dirname(concPath), { recursive: true });

  writeFileSync(benchPath, header);
  writeFileSync(concPath, header);
  console.log('[INFO] Reset results directory (benchmark.csv, concurrent.csv).\n');
}

export async function main() {
  const targets = [
    { name: 'CognoDB', uri: config.cognoDB, user: config.cognodbUsername, pass: config.cognodbPassword },
    { name: 'Neo4j', uri: config.neo4j, user: config.neo4jUsername, pass: config.neo4jPassword },
    { name: 'Memgraph', uri: config.Memgraph, user: config.memgraphUsername, pass: config.memgraphPassword },
  ].filter((target) => target.uri.trim().length > 0);

  if (targets.length === 0) {
    console.log('No database URIs configured. Set one of: COGNO_URI, NEO4J_URI, MEMGRAPH_URI.');
    return;
  }

  resetResultsCsv();
  console.log('Starting benchmark...\n');

  for (const target of targets) {
    console.log(`\n=== ${target.name} ===`);
    try {
      if (Bun.env.LOAD_DATA === 'true') {
        await loadDataset(
          target.uri,
          target.user,
          target.pass,
          './data/node.csv',
          './data/relationships.csv',
          benchmarkConfig.batchSize
        );
      }
      await runHopBenchmark(target.uri, target.user, target.pass, target.name);
      await runConcurrentWorkload(target.uri, target.user, target.pass, target.name);
    } catch (err: any) {
      console.log(`[SKIP] ${target.name} benchmark failed: ${err?.message?.slice(0, 120) ?? String(err)}`);
    }
  }

  console.log('\nAll benchmarks complete!');
}

if (import.meta.main) {
  main().catch((err) => {
    console.error('Fatal Error:', err);
    process.exit(1);
  });
}
