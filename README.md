# Graph Database Cloud Benchmarking Suite

> WEXA AI take-home assignment work-in-progress: a reproducible benchmark harness for comparing CognoDB Cloud with comparable graph database platforms.

## Status

This repository currently supports automated benchmarks for five graph databases:

1. CognoDB Cloud c0
2. Neo4j AuraDB Free
3. Memgraph in Docker with resource limits
4. ArangoDB in Docker with resource limits
5. FalkorDB in Docker with resource limits

This satisfies the assignment's minimum platform count: CognoDB plus four other graph databases. No final benchmark claims should be made until `results/*.csv` contain successful rows for every platform included in the README tables.

## What The Harness Measures

- Data ingestion throughput for nodes and relationships
- Cold-start latency before warm-up
- 1-hop, 2-hop, and 3-hop traversal latency
- Indexed point lookup latency
- Relationship-count aggregation latency
- Sustained mixed read/write throughput at 1, 10, and 40 concurrent clients
- Resource footprint where the platform exposes it

Read workloads default to 100 measured iterations after 30 warm-up runs.

## Project Structure

```text
project_congodb/
  start.ts                  Entry point: starts Docker and runs the benchmark
  src/
    index.ts                Orchestrates configured database targets
    config.ts               Environment-driven benchmark configuration
    loader.ts               CSV loader using batched UNWIND Cypher
    benchmark.ts            Single-client latency workloads
    concurrent.ts           Sustained mixed read/write concurrency workload
    arango.ts               ArangoDB HTTP/AQL adapter
    falkor.ts               FalkorDB RESP/GRAPH.QUERY adapter
    csv.ts                  Shared CSV output helpers
    stats.ts                Percentile and summary statistics
  data/
    node.csv                User nodes
    relationships.csv       FRIENDS relationships
  results/
    benchmark.csv           Per-iteration latency rows
    concurrent.csv          Mixed workload latency rows
    concurrent_qps.csv      Sustained QPS rows
    load.csv                Ingestion throughput rows
    summary.md              Generated markdown summary
  summarize-results.ts      Builds results/summary.md from raw CSVs
  generate-charts.ts        Builds simple SVG charts from raw CSVs
  collect-footprint.ts      Records local Docker footprint and managed-tier caveats
  docker-compose.yml        Memgraph, ArangoDB, and FalkorDB services
  .env.example              Secret-free environment template
  package.json
  tsconfig.json
```

## Dataset

The intended dataset is a subset of the public SNAP soc-Pokec social network.

- Source: https://snap.stanford.edu/data/soc-Pokec.html
- Target size: 100k-500k relationships so the data fits the smallest free tier
- Node label: `:User`
- Relationship type: `:FRIENDS`
- Indexed property: `User.id`

Expected CSV files:

| File | Columns |
| --- | --- |
| `data/node.csv` | `user_id`, `AGE`, `gender`, `region`, `registration`, `last_login` |
| `data/relationships.csv` | `source`, `target` |

Node loading stores the documented user properties. Relationship loading creates directed `FRIENDS` edges between matching users.

## Methodology

The benchmark uses the same client machine, dataset, and equivalent logical workloads for every platform. CognoDB, Neo4j, and Memgraph use Cypher over Bolt. FalkorDB uses Cypher through `GRAPH.QUERY`. ArangoDB uses equivalent AQL traversals over an edge collection.

Free tiers rarely expose identical hardware. Treat resource parity as a documented constraint, not a claim of perfect equality. Record each platform's advertised limits and any caveats before interpreting the results.

| Platform | Deployment | Current resource note |
| --- | --- | --- |
| CognoDB Cloud | Managed c0 instance | Fixed free tier; document selected region |
| Neo4j AuraDB | Managed free instance | Free tier may expose different RAM/storage than CognoDB |
| Memgraph | Local Docker container | Capped in `docker-compose.yml`; not a managed cloud platform |
| ArangoDB | Local Docker container | Capped in `docker-compose.yml`; AQL query language |
| FalkorDB | Local Docker container | Capped in `docker-compose.yml`; Redis/GRAPH.QUERY protocol |

## Workloads

### Data Loading

```cypher
UNWIND $rows AS row
MERGE (n:User {id: row.id})
SET n.age = row.age,
    n.gender = row.gender,
    n.region = row.region,
    n.registration = row.registration,
    n.last_login = row.last_login
```

```cypher
UNWIND $rows AS row
MATCH (a:User {id: toInteger(row.source)})
MATCH (b:User {id: toInteger(row.target)})
CREATE (a)-[:FRIENDS]->(b)
```

### Traversals

```cypher
MATCH (a:User {id: $startId})-[:FRIENDS*1..1]->(b:User)
RETURN count(b) AS count
```

The harness runs the same shape for depths 1, 2, and 3 with randomly selected start IDs.

### Point Lookup

```cypher
MATCH (n:User {id: $id})
RETURN n.age AS age, n.region AS region
```

### Aggregation

```cypher
MATCH (u:User {id: $startId})-[:FRIENDS]->(f)
RETURN u.id AS user_id, count(f) AS friend_count
```

### Mixed Concurrency

Each client repeatedly runs two reads and one short write for `CONCURRENCY_DURATION_SEC` seconds. The default sweep is 1, 10, and 40 concurrent clients.

## Setup

Prerequisites:

- Bun 1.1+
- Docker Desktop for Memgraph, ArangoDB, and FalkorDB
- Free-tier database accounts for managed platforms

Install dependencies:

```bash
bun install
```

Create `.env`:

```bash
cp .env.example .env
```

Fill in real credentials only in `.env`. Do not commit `.env`.

```env
COGNO_URI=bolt+s://<instance-host-from-console>
COGNODB_USERNAME=cognodb
COGNODB_PASSWORD=<password>

NEO4J_URI=neo4j+s://<instance-id>.databases.neo4j.io
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=<password>

MEMGRAPH_URI=bolt://localhost:7687
MEMGRAPH_USERNAME=
MEMGRAPH_PASSWORD=

ARANGO_URI=http://localhost:8529
ARANGO_USERNAME=root
ARANGO_PASSWORD=openbenchmark
ARANGO_DATABASE=graph_benchmark

FALKOR_URI=redis://localhost:6379
FALKOR_USERNAME=
FALKOR_PASSWORD=
FALKOR_DATABASE=graph_benchmark

LOAD_DATA=false
BATCH_SIZE=5000
ITERATIONS=100
WARMUP_RUNS=30
CONCURRENCY_DURATION_SEC=10

EXTRA_BOLT_TARGETS_JSON=
```

Use `EXTRA_BOLT_TARGETS_JSON` for additional Bolt/Cypher-compatible databases:

```json
[{"name":"ExampleGraph","uri":"bolt://localhost:7688","username":"","password":""}]
```

## Running

Check connectivity:

```bash
docker compose up -d
bun run test:connections
```

First run against an empty database:

```bash
LOAD_DATA=true bun start
```

Subsequent runs:

```bash
LOAD_DATA=false bun start
```

On Windows PowerShell, use `bun.cmd` if script execution policy blocks `bun.ps1`:

```powershell
bun.cmd run build
bun.cmd run start
```

## Results

Raw outputs:

| File | Contents |
| --- | --- |
| `results/load.csv` | Ingestion throughput and total load time |
| `results/benchmark.csv` | Per-iteration cold-start, traversal, lookup, and aggregation latency |
| `results/concurrent.csv` | Mixed workload samples for each concurrency level |
| `results/concurrent_qps.csv` | Sustained QPS by database and concurrency level |
| `results/failures.csv` | Failed or skipped platform runs with error messages |
| `results/run_metadata.csv` | Run configuration, timestamp, and target list |
| `results/footprint.csv` | Advertised limits plus observed Docker memory/storage where available |
| `results/summary.md` | Generated markdown table from raw CSVs |
| `results/charts/*.svg` | Generated latency and throughput charts |

Generate the summary table:

```bash
bun run summarize
bun run charts
bun run footprint
```

Do not publish a numeric results matrix until these CSV files contain rows for every database being compared.

| Category | Metric | CognoDB | Neo4j AuraDB | Memgraph | ArangoDB | FalkorDB |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Data loading | Nodes/sec | TODO | TODO | TODO | TODO | TODO |
| Data loading | Relationships/sec | TODO | TODO | TODO | TODO | TODO |
| Traversal 1-hop | p50 / p95 ms | TODO | TODO | TODO | TODO | TODO |
| Traversal 2-hop | p50 / p95 ms | TODO | TODO | TODO | TODO | TODO |
| Traversal 3-hop | p50 / p95 ms | TODO | TODO | TODO | TODO | TODO |
| Lookup | p50 / p95 ms | TODO | TODO | TODO | TODO | TODO |
| Aggregation | p50 / p95 ms | TODO | TODO | TODO | TODO | TODO |
| Mixed workload | QPS at 1 / 10 / 40 clients | TODO | TODO | TODO | TODO | TODO |
| Footprint | Disk / memory | TODO | TODO | TODO | TODO | TODO |

## Caveats To Record

- Free-tier throttling or suspension behavior
- Region and network distance from the benchmark client
- Any resource mismatch between managed free tiers
- Docker resource caps and host machine specs
- Query-language differences for ArangoDB AQL versus Cypher-based platforms
- FalkorDB Cypher dialect differences if any query needs adaptation
- Timeouts, failed loads, partial runs, or unavailable footprint metrics

## Pre-Submission Checklist

- [ ] Rotate any credentials that were previously copied into `.env.example`.
- [x] Add at least two more graph databases.
- [ ] Run every workload against every database with `LOAD_DATA=true` once.
- [ ] Run `bun run summarize`.
- [ ] Run `bun run footprint`.
- [ ] Include failed/skipped rows from `results/failures.csv` in the caveats section.
- [ ] Keep raw CSV results with successful rows.
- [ ] Replace TODO result cells with values computed from raw outputs.
- [ ] Document instance specs, region, client machine, versions, and caveats.
- [ ] Confirm the public repository contains no secrets or private connection URIs.
