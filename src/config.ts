function intEnv(name: string, fallback: number): number {
  const parsed = Number(Bun.env[name]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export interface BenchmarkTarget {
  name: string;
  kind: 'bolt' | 'arango' | 'falkor';
  uri: string;
  user: string;
  pass: string;
  database?: string;
}

function extraBoltTargets(): BenchmarkTarget[] {
  const raw = Bun.env.EXTRA_BOLT_TARGETS_JSON?.trim();
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error('EXTRA_BOLT_TARGETS_JSON must be an array');
    }

    return parsed.map((target, index) => {
      if (typeof target?.name !== 'string' || typeof target?.uri !== 'string') {
        throw new Error(`target at index ${index} must include string name and uri`);
      }

      return {
        name: target.name,
        kind: 'bolt',
        uri: target.uri,
        user: typeof target.username === 'string' ? target.username : '',
        pass: typeof target.password === 'string' ? target.password : '',
      };
    });
  } catch (err: any) {
    throw new Error(`Invalid EXTRA_BOLT_TARGETS_JSON: ${err?.message ?? String(err)}`);
  }
}

export const config = {
  cognoDB: Bun.env.COGNO_URI ?? '',
  neo4j: Bun.env.NEO4J_URI ?? '',
  Memgraph: (Bun.env.MEMGRAPH_URI && Bun.env.MEMGRAPH_URI.trim().length > 0) ? Bun.env.MEMGRAPH_URI : 'bolt://localhost:7687',
  arango: (Bun.env.ARANGO_URI && Bun.env.ARANGO_URI.trim().length > 0) ? Bun.env.ARANGO_URI : 'http://localhost:8529',
  falkor: (Bun.env.FALKOR_URI && Bun.env.FALKOR_URI.trim().length > 0) ? Bun.env.FALKOR_URI : 'redis://localhost:6379',

  cognodbUsername: Bun.env.COGNODB_USERNAME ?? '',
  cognodbPassword: Bun.env.COGNODB_PASSWORD ?? '',
  neo4jUsername: Bun.env.NEO4J_USERNAME ?? '',
  neo4jPassword: Bun.env.NEO4J_PASSWORD ?? '',
  memgraphUsername: Bun.env.MEMGRAPH_USERNAME ?? '',
  memgraphPassword: Bun.env.MEMGRAPH_PASSWORD ?? '',
  arangoUsername: Bun.env.ARANGO_USERNAME ?? 'root',
  arangoPassword: Bun.env.ARANGO_PASSWORD ?? 'openbenchmark',
  arangoDatabase: Bun.env.ARANGO_DATABASE ?? 'graph_benchmark',
  falkorUsername: Bun.env.FALKOR_USERNAME ?? '',
  falkorPassword: Bun.env.FALKOR_PASSWORD ?? '',
  falkorDatabase: Bun.env.FALKOR_DATABASE ?? 'graph_benchmark',
};

export const benchmarkConfig = {
  batchSize: intEnv('BATCH_SIZE', 5000),
  iterations: intEnv('ITERATIONS', 100),
  warmupRuns: intEnv('WARMUP_RUNS', 30),
  concurrencyDurationSec: intEnv('CONCURRENCY_DURATION_SEC', 10),
};

export const workloadConfig = {
  concurrency: intEnv('CONCURRENCY', 40),
  hopDepths: [1, 2, 3],
};

const builtInTargets: BenchmarkTarget[] = [
  { name: 'CognoDB', kind: 'bolt', uri: config.cognoDB, user: config.cognodbUsername, pass: config.cognodbPassword },
  { name: 'Neo4j', kind: 'bolt', uri: config.neo4j, user: config.neo4jUsername, pass: config.neo4jPassword },
  { name: 'Memgraph', kind: 'bolt', uri: config.Memgraph, user: config.memgraphUsername, pass: config.memgraphPassword },
  { name: 'ArangoDB', kind: 'arango', uri: config.arango, user: config.arangoUsername, pass: config.arangoPassword, database: config.arangoDatabase },
  { name: 'FalkorDB', kind: 'falkor', uri: config.falkor, user: config.falkorUsername, pass: config.falkorPassword, database: config.falkorDatabase },
];

export const configuredTargets: BenchmarkTarget[] = [
  ...builtInTargets,
  ...extraBoltTargets(),
].filter((target) => target.uri.trim().length > 0);
