import { execFileSync } from 'node:child_process';
import { appendCsvRows, resetCsv } from './src/csv';

interface FootprintRow {
  database: string;
  deployment: string;
  cpu_limit: string;
  memory_limit: string;
  storage_limit: string;
  observed_memory: string;
  observed_storage: string;
  notes: string;
}

function dockerOutput(args: string[]): string {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function containerMetric(container: string, format: string): string {
  try {
    return dockerOutput(['stats', '--no-stream', '--format', format, container]);
  } catch {
    return 'not observable';
  }
}

function volumeSize(volume: string): string {
  try {
    const output = dockerOutput([
      'run',
      '--rm',
      '-v',
      `${volume}:/data:ro`,
      'alpine',
      'sh',
      '-lc',
      'du -sh /data | cut -f1',
    ]);
    return output || 'not observable';
  } catch {
    return 'not observable';
  }
}

const rows: FootprintRow[] = [
  {
    database: 'CognoDB',
    deployment: 'managed cloud c0',
    cpu_limit: '0.5 burstable vCPU advertised',
    memory_limit: '256 MB advertised',
    storage_limit: '1 GB advertised',
    observed_memory: 'not observable',
    observed_storage: 'not observable',
    notes: 'Managed free tier; use provider console if footprint is exposed.',
  },
  {
    database: 'Neo4j',
    deployment: 'managed cloud free tier',
    cpu_limit: 'provider free-tier value',
    memory_limit: 'provider free-tier value',
    storage_limit: 'provider free-tier value',
    observed_memory: 'not observable',
    observed_storage: 'not observable',
    notes: 'Managed free tier; record advertised specs and console metrics manually.',
  },
  {
    database: 'Memgraph',
    deployment: 'local Docker',
    cpu_limit: '0.5 CPU in docker-compose.yml',
    memory_limit: '512 MB in docker-compose.yml',
    storage_limit: 'local Docker volume',
    observed_memory: containerMetric('memgraph', '{{.MemUsage}}'),
    observed_storage: volumeSize('memgraph-data'),
    notes: 'Local self-hosted comparison, resource capped by Docker Compose.',
  },
  {
    database: 'ArangoDB',
    deployment: 'local Docker',
    cpu_limit: '0.5 CPU in docker-compose.yml',
    memory_limit: '512 MB in docker-compose.yml',
    storage_limit: 'local Docker volume',
    observed_memory: containerMetric('arangodb', '{{.MemUsage}}'),
    observed_storage: volumeSize('arangodb-data'),
    notes: 'Local self-hosted comparison, resource capped by Docker Compose.',
  },
  {
    database: 'FalkorDB',
    deployment: 'local Docker',
    cpu_limit: '0.5 CPU in docker-compose.yml',
    memory_limit: '512 MB in docker-compose.yml',
    storage_limit: 'local Docker volume',
    observed_memory: containerMetric('falkordb', '{{.MemUsage}}'),
    observed_storage: volumeSize('falkordb-data'),
    notes: 'Local self-hosted comparison, resource capped by Docker Compose.',
  },
];

resetCsv(
  './results/footprint.csv',
  'database,deployment,cpu_limit,memory_limit,storage_limit,observed_memory,observed_storage,notes'
);
appendCsvRows(
  './results/footprint.csv',
  'database,deployment,cpu_limit,memory_limit,storage_limit,observed_memory,observed_storage,notes',
  rows.map((row) => [
    row.database,
    row.deployment,
    row.cpu_limit,
    row.memory_limit,
    row.storage_limit,
    row.observed_memory,
    row.observed_storage,
    row.notes,
  ])
);

console.log('Wrote results/footprint.csv');
