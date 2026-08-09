import { benchmarkConfig, configuredTargets } from './config';
import { loadDataset, hasBoltData } from './loader';
import { runHopBenchmark } from './benchmark';
import { runConcurrentWorkload } from './concurrent';
import { appendCsvRows, resetCsv } from './csv';
import { loadArangoDataset, runArangoBenchmark, runArangoConcurrent, hasArangoData } from './arango';
import { loadFalkorDataset, runFalkorBenchmark, runFalkorConcurrent, hasFalkorData } from './falkor';

function resetResultsCsv() {
  resetCsv('./results/benchmark.csv', 'database,benchmark,iteration,latency_ms');
  resetCsv('./results/concurrent.csv', 'database,benchmark,iteration,latency_ms');
  resetCsv('./results/concurrent_qps.csv', 'database,concurrency,qps,total_queries,elapsed_sec,duration_sec');
  resetCsv('./results/load.csv', 'database,nodes_loaded,relationships_loaded,node_ingest_per_sec,relationship_ingest_per_sec,total_load_time_sec');
  resetCsv('./results/failures.csv', 'database,stage,error');
  resetCsv('./results/run_metadata.csv', 'key,value');
  appendCsvRows('./results/run_metadata.csv', 'key,value', [
    ['started_at', new Date().toISOString()],
    ['load_data', Bun.env.LOAD_DATA ?? 'false'],
    ['batch_size', benchmarkConfig.batchSize],
    ['iterations', benchmarkConfig.iterations],
    ['warmup_runs', benchmarkConfig.warmupRuns],
    ['concurrency_duration_sec', benchmarkConfig.concurrencyDurationSec],
    ['targets', configuredTargets.map((target) => target.name).join('|')],
  ]);
  console.log('[INFO] Reset results directory.\n');
}

export async function main() {
  const targets = configuredTargets;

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
        let hasData = false;
        if (Bun.env.FORCE_LOAD_DATA !== 'true') {
          if (target.kind === 'arango') {
            hasData = await hasArangoData(target);
          } else if (target.kind === 'falkor') {
            hasData = await hasFalkorData(target);
          } else {
            hasData = await hasBoltData(target.uri, target.user, target.pass);
          }
        }

        if (hasData) {
          console.log(`[INFO] ${target.name} already contains data. Skipping load step (use FORCE_LOAD_DATA=true to reload).`);
        } else {
          console.log(`[INFO] Loading dataset for ${target.name}...`);
          if (target.kind === 'arango') {
            await loadArangoDataset(target, './data/node.csv', './data/relationships.csv', benchmarkConfig.batchSize);
          } else if (target.kind === 'falkor') {
            await loadFalkorDataset(target, './data/node.csv', './data/relationships.csv', benchmarkConfig.batchSize);
          } else {
            await loadDataset(
              target.uri,
              target.user,
              target.pass,
              target.name,
              './data/node.csv',
              './data/relationships.csv',
              benchmarkConfig.batchSize
            );
          }
        }
      }

      if (target.kind === 'arango') {
        await runArangoBenchmark(target);
        await runArangoConcurrent(target);
      } else if (target.kind === 'falkor') {
        await runFalkorBenchmark(target);
        await runFalkorConcurrent(target);
      } else {
        await runHopBenchmark(target.uri, target.user, target.pass, target.name);
        await runConcurrentWorkload(target.uri, target.user, target.pass, target.name);
      }
    } catch (err: any) {
      const message = err?.message ?? String(err);
      appendCsvRows('./results/failures.csv', 'database,stage,error', [[target.name, 'benchmark', message]]);
      console.log(`[SKIP] ${target.name} benchmark failed: ${message.slice(0, 120)}`);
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
