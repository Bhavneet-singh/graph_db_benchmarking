# Benchmark Summary

Generated from raw CSV files for 5 database(s).

| Category | Metric | ArangoDB | CognoDB | FalkorDB | Memgraph | Neo4j |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Data loading | Nodes/sec | TODO | TODO | TODO | TODO | TODO |
| Data loading | Relationships/sec | TODO | TODO | TODO | TODO | TODO |
| Data loading | Total load sec | TODO | TODO | TODO | TODO | TODO |
| Latency | cold_start p50 / p95 ms | 9.16 / 9.16 | 307.59 / 307.59 | 24.84 / 24.84 | TODO | TODO |
| Latency | 1-hop p50 / p95 ms | 9.26 / 9.26 | 379.26 / 379.26 | 9.79 / 9.79 | TODO | TODO |
| Latency | 2-hop p50 / p95 ms | 8.41 / 8.41 | 321.48 / 321.48 | 20.55 / 20.55 | TODO | TODO |
| Latency | 3-hop p50 / p95 ms | 7.10 / 7.10 | 332.83 / 332.83 | 29.91 / 29.91 | TODO | TODO |
| Latency | lookup p50 / p95 ms | 6.88 / 6.88 | 302.44 / 302.44 | 15.10 / 15.10 | TODO | TODO |
| Latency | aggregation p50 / p95 ms | 6.85 / 6.85 | 309.14 / 309.14 | 15.63 / 15.63 | TODO | TODO |
| Mixed workload | QPS by concurrency | 1: 149.28 / 10: 124.99 / 40: 194.57 | 1: 1.23 / 10: 3.78 / 40: 13.24 | 1: 64.48 / 10: 517.84 / 40: 746.21 | TODO | TODO |
| Footprint | Observed memory / storage | not observable / not observable | not observable / not observable | not observable / not observable | not observable / not observable | not observable / not observable |

## Failed Or Skipped Runs

- Neo4j (benchmark): No :User nodes found — load data first (LOAD_DATA=true)
- Memgraph (benchmark): No :User nodes found — load data first (LOAD_DATA=true)
