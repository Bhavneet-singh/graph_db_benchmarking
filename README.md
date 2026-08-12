# Graph Database Cloud Benchmarking Suite

Reproducible harness comparing **CognoDB Cloud** vs. other graph databases (latency, throughput, footprint) on the same dataset and workloads.

Supports out of the box:

| # | Platform | Access | Query |
|---|----------|--------|-------|
| 1 | CognoDB Cloud c0 (managed) | `bolt+s://` | Cypher/Bolt |
| 2 | Neo4j AuraDB Free (managed) | `neo4j+s://` | Cypher/Bolt |
| 3 | Memgraph (Docker, 0.5 CPU/512MB) | `bolt://localhost:7687` | Cypher/Bolt |
| 4 | ArangoDB 3.12 (Docker, 0.5 CPU/512MB) | `http://localhost:8529` | AQL/HTTP |
| 5 | FalkorDB (Docker, 0.5 CPU/512MB) | `redis://localhost:6379` | Cypher/`GRAPH.QUERY` |

Add more Bolt/Cypher targets via `EXTRA_BOLT_TARGETS_JSON` (no code changes).

## Setup

```bash
bun install
cp .env.example .env    # Windows: Copy-Item .env.example .env
# edit .env with real credentials/URIs
```

Requires [Bun](https://bun.sh) and [Docker](https://www.docker.com/) (for local targets), plus dataset files `data/node.csv` / `data/relationships.csv` (gitignored). On Windows PowerShell, use `bun.cmd` if the `bun` shim is blocked.

## Configuration (`.env`)

Targets — leave URI empty to skip:

- **CognoDB**: `COGNO_URI`, `COGNODB_USERNAME`, `COGNODB_PASSWORD`
- **Neo4j**: `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`
- **Memgraph**: `MEMGRAPH_URI` (`bolt://localhost:7687`)
- **ArangoDB**: `ARANGO_URI` (`http://localhost:8529`), `ARANGO_USERNAME`(`root`), `ARANGO_PASSWORD`(`openbenchmark`), `ARANGO_DATABASE`(`graph_benchmark`)
- **FalkorDB**: `FALKOR_URI` (`redis://localhost:6379`), `FALKOR_DATABASE`(`graph_benchmark`)

Knobs: `LOAD_DATA=false`, `FORCE_LOAD_DATA=false`, `BATCH_SIZE=5000`, `ITERATIONS=100`, `WARMUP_RUNS=30`, `CONCURRENCY_DURATION_SEC=10`, `CONCURRENCY=40`, `EXTRA_BOLT_TARGETS_JSON=`.

```json
EXTRA_BOLT_TARGETS_JSON=[{"name":"ExampleGraph","uri":"bolt://localhost:7688","username":"","password":""}]
```


## Dataset

Subset of [SNAP soc-Pokec](https://snap.stanford.edu/data/soc-Pokec.html) (~100k–500k edges). `:User` nodes with indexed `id`, directed `:FRIENDS` edges.

- `data/node.csv` — `user_id`, `AGE`, `gender`, `region`, `registration`, `last_login`
- `data/relationships.csv` — `source`, `target`

> Neo4j caps node load at **150,000** to fit AuraDB Free; others load everything.

## Workloads

Ingestion (nodes/rels per sec, total time) · cold-start latency + warm-up · 1/2/3-hop traversal · indexed point lookup · relationship-count aggregation · mixed read/write QPS at 1/10/40 clients · resource footprint.

Latency workloads report mean, median, min/max, stddev, p50/p95/p99, throughput.

## Running

```bash
docker compose up -d
bun run test:connections        # verify every target connects

LOAD_DATA=true bun start        # first run: load data + benchmark
LOAD_DATA=false bun start       # later runs: reuse loaded data
LOAD_DATA=true FORCE_LOAD_DATA=true bun start   # force reload
```

## Results (`results/`)

`load.csv` (ingestion) · `benchmark.csv` (per-iteration latency) · `concurrent.csv` (mixed samples) · `concurrent_qps.csv` (QPS by db/concurrency) · `failures.csv` (failed runs) · `run_metadata.csv` (run config) · `footprint.csv` (limits/observed) · `summary.md` (results) · `charts/*.svg` (charts).

Post-process after a run (results must cover **every** compared database before publishing numbers):

```bash
bun run summarize
bun run charts
bun run footprint
```

## Caveats

- Free tiers may throttle/suspend; region & network distance affect cloud results.
- Local Docker targets are resource-capped; record host specs.
- ArangoDB uses AQL; everything else uses Cypher.
- Neo4j loads fewer nodes (150k cap).
- Check `results/failures.csv` (e.g. CognoDB "Connection was closed by server") before publishing.

## License

Provided as a take-home assignment deliverable; assume all rights reserved unless stated otherwise.

