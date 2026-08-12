# Graph Database Cloud Benchmarking Suite

A reproducible benchmark harness that compares **CognoDB Cloud** against other graph databases (latency, throughput, resource footprint) using an identical dataset and equivalent workloads.

Supported out of the box:

| # | Platform | Deployment | Access | Query |
|---|----------|-----------|--------|-------|
| 1 | CognoDB Cloud c0 | Managed free tier | `bolt+s://` | Cypher/Bolt |
| 2 | Neo4j AuraDB Free | Managed free tier | `neo4j+s://` | Cypher/Bolt |
| 3 | Memgraph | Docker (0.5 CPU / 512 MB) | `bolt://localhost:7687` | Cypher/Bolt |
| 4 | ArangoDB 3.12 | Docker (0.5 CPU / 512 MB) | `http://localhost:8529` | AQL/HTTP |
| 5 | FalkorDB | Docker (0.5 CPU / 512 MB) | `redis://localhost:6379` | Cypher/`GRAPH.QUERY` |

Extra Bolt/Cypher-compatible targets can be added via `EXTRA_BOLT_TARGETS_JSON` without code changes.

## Project Structure

```text
start.ts                 # Entry: docker compose up + run benchmark
test-connections.ts      # Connectivity diagnostics
summarize-results.ts     # Builds results/summary.md from raw CSVs
generate-charts.ts       # Builds SVG charts from raw CSVs
collect-footprint.ts     # Records Docker/managed footprint
docker-compose.yml       # Memgraph, ArangoDB, FalkorDB
src/
  index.ts               # Orchestrates targets
  config.ts              # Env-driven configuration
  loader.ts              # Batched UNWIND Cypher loader (Bolt)
  benchmark.ts           # Single-client latency workloads (Bolt)
  concurrent.ts          # Mixed read/write concurrency (Bolt)
  arango.ts              # ArangoDB HTTP/AQL adapter
  falkor.ts              # FalkorDB RESP/GRAPH.QUERY adapter
  csv.ts, stats.ts       # CSV helpers + percentile stats
data/                    # node.csv, relationships.csv (gitignored)
results/                 # CSV outputs, summary.md, charts (mostly gitignored)
```

## Execution Flow

```mermaid
flowchart TD
    A[Start: start.ts] --> B[Load .env & CLI flags]
    B --> C{TARGET DB?}
    C -->|Neo4j / Cogno / Memgraph| D1[BoltDriver (neo4j-driver)]
    C -->|ArangoDB| D2[HTTPDriver (node-fetch)]
    C -->|FalkorDB| D3[RESPDriver (socket)]

    L[loader.load()] --> D1 & D2 & D3
    L --> E[Dataset ready]

    B -->|mode=latency| F[runBenchmark()]
    B -->|mode=concurrent| G[runConcurrent()]

    F --> H[Iterate query families (1‑hop,2‑hop,3‑hop)]
    H --> I[driver.run(query)]
    I --> J[Collect timings]
    J --> K[Write results/benchmark.csv]

    G --> M[Spawn N async workers]
    M --> N[Each worker: loop { random read/write }]
    N --> O[driver.run(query) (non‑blocking)]
    O --> P[Track per‑worker QPS]
    P --> Q[Aggregate QPS]
    Q --> R[Write results/concurrent.csv]

    K & R --> S[Close driver sessions]
    S --> T[Done]

    classDef driver fill:#a2d5f2,stroke:#0b5394;
    class D1,D2,D3 driver;
    classDef db fill:#cfe2f3,stroke:#073763;
    class D1,D2,D3 db;
```


## Prerequisites

- [Bun](https://bun.sh) (runtime), [Docker](https://www.docker.com/) (for local targets)
- CognoDB and/or Neo4j accounts (optional — skip if not using them)
- Dataset files `data/node.csv` and `data/relationships.csv` (gitignored)
- On Windows PowerShell, use `bun.cmd` if script policy blocks `bun`

## Setup

```bash
bun install
cp .env.example .env       # Windows: Copy-Item .env.example .env
# edit .env with real credentials/URIs
```

## Configuration (`.env`)

Targets (left empty → skipped):

| Variable | Default |
|----------|---------|
| `COGNO_URI`, `COGNODB_USERNAME`, `COGNODB_PASSWORD` | — |
| `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD` | — |
| `MEMGRAPH_URI` | `bolt://localhost:7687` |
| `ARANGO_URI` / `ARANGO_USERNAME` / `ARANGO_PASSWORD` / `ARANGO_DATABASE` | `http://localhost:8529` / `root` / `openbenchmark` / `graph_benchmark` |
| `FALKOR_URI`, `FALKOR_DATABASE` | `redis://localhost:6379` / `graph_benchmark` |

Benchmark knobs (with defaults): `LOAD_DATA=false`, `FORCE_LOAD_DATA=false`, `BATCH_SIZE=5000`, `ITERATIONS=100`, `WARMUP_RUNS=30`, `CONCURRENCY_DURATION_SEC=10`, `CONCURRENCY=40`, `EXTRA_BOLT_TARGETS_JSON=`.

Extra Bolt target example:

```json
EXTRA_BOLT_TARGETS_JSON=[{"name":"ExampleGraph","uri":"bolt://localhost:7688","username":"","password":""}]
```

## Dataset

Subset of [SNAP soc-Pokec](https://snap.stanford.edu/data/soc-Pokec.html) (~100k–500k edges). `:User` nodes with indexed `id`, directed `:FRIENDS` edges.

- `data/node.csv` — consumes `user_id`, `AGE`, `gender`, `region`, `registration`, `last_login`
- `data/relationships.csv` — `source`, `target`

> Neo4j caps node load at **150,000** to fit AuraDB Free; other platforms load everything.


## Workloads

- Data ingestion (nodes/sec, rels/sec, total time)
- Cold-start latency + warm-up runs
- 1/2/3-hop traversal latency
- Indexed point lookup latency
- Relationship-count aggregation latency
- Mixed read/write throughput (QPS) at 1/10/40 concurrent clients
- Resource footprint (CPU/memory/storage, observed where possible)

Latency workloads report mean, median, min/max, stddev, p50/p95/p99, and throughput.

## Running

```bash
docker compose up -d
bun run test:connections      # verify every target connects

LOAD_DATA=true bun start      # first run: load data + benchmark
LOAD_DATA=false bun start     # later runs: reuse loaded data
LOAD_DATA=true FORCE_LOAD_DATA=true bun start   # force reload
```

## Results

Generated under `results/`:

| File | Contents |
|------|----------|
| `load.csv` | Ingestion throughput & total load time |
| `benchmark.csv` | Per-iteration latency (cold start, hops, lookup, aggregation) |
| `concurrent.csv` | Mixed-workload latency samples |
| `concurrent_qps.csv` | QPS by database & concurrency |
| `failures.csv` | Failed/skipped runs with errors |
| `run_metadata.csv` | Run config, timestamp, target list |
| `footprint.csv` | Advertised limits + observed Docker metrics |
| `summary.md` | Generated markdown results |
| `charts/*.svg` | Latency & throughput charts |

Post-process after a run (results must contain rows for **every** compared database before publishing numbers):

```bash
bun run summarize
bun run charts
bun run footprint
```

## Caveats

- Managed free tiers may throttle/suspend; region & network distance affect cloud results.
- Local Docker targets are resource-capped (0.5 CPU / 512 MB); record host specs.
- Query language differs: ArangoDB uses AQL; everything else uses Cypher.
- Neo4j loads fewer nodes (150k cap).
- Check `results/failures.csv` (e.g. CognoDB "Connection was closed by server") before publishing.

## License

Provided as a take-home assignment deliverable; assume all rights reserved unless stated otherwise.

