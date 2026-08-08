function intEnv(name: string, fallback: number): number {
  const parsed = Number(Bun.env[name]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config = {
  cognoDB: Bun.env.COGNO_URI ?? '',
  neo4j: Bun.env.NEO4J_URI ?? '',
  Memgraph: (Bun.env.MEMGRAPH_URI && Bun.env.MEMGRAPH_URI.trim().length > 0) ? Bun.env.MEMGRAPH_URI : 'bolt://localhost:7687',

  cognodbUsername: Bun.env.COGNODB_USERNAME ?? '',
  cognodbPassword: Bun.env.COGNODB_PASSWORD ?? '',
  neo4jUsername: Bun.env.NEO4J_USERNAME ?? '',
  neo4jPassword: Bun.env.NEO4J_PASSWORD ?? '',
  memgraphUsername: Bun.env.MEMGRAPH_USERNAME ?? '',
  memgraphPassword: Bun.env.MEMGRAPH_PASSWORD ?? '',
};

export const benchmarkConfig = {
  batchSize: intEnv('BATCH_SIZE', 5000),
  iterations: intEnv('ITERATIONS', 20),
  warmupRuns: intEnv('WARMUP_RUNS', 5),
};

export const workloadConfig = {
  concurrency: intEnv('CONCURRENCY', 40),
  hopDepths: [1, 2, 3],
};
