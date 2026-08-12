# Benchmark Summary

Generated from raw CSV files for 5 database(s).

| Category | Metric | ArangoDB | CognoDB | FalkorDB | Memgraph | Neo4j |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Data loading | Nodes/sec | TODO | TODO | TODO | TODO | TODO |
| Data loading | Relationships/sec | TODO | TODO | TODO | TODO | TODO |
| Data loading | Total load sec | TODO | TODO | TODO | TODO | TODO |
| Latency | cold_start p50 / p95 ms | 5.24 / 5.24 | 453.39 / 453.39 | 15.39 / 15.39 | 11.69 / 11.69 | 521.84 / 521.84 |
| Latency | 1-hop p50 / p95 ms | 5.92 / 12.87 | 306.69 / 416.73 | 15.48 / 16.70 | 5.67 / 25.26 | 88.07 / 96.29 |
| Latency | 2-hop p50 / p95 ms | 5.82 / 7.84 | 319.35 / 421.54 | 15.41 / 15.95 | 4.15 / 6.70 | 87.22 / 89.00 |
| Latency | 3-hop p50 / p95 ms | 5.81 / 6.31 | 322.59 / 426.91 | 15.41 / 27.60 | 4.28 / 6.75 | 87.70 / 96.62 |
| Latency | lookup p50 / p95 ms | 6.22 / 7.17 | 323.98 / 416.11 | 15.62 / 16.18 | 3.89 / 5.25 | 87.12 / 93.99 |
| Latency | aggregation p50 / p95 ms | 5.99 / 7.28 | 306.72 / 420.87 | 15.69 / 17.02 | 4.45 / 6.29 | 87.38 / 94.49 |
| Mixed workload | QPS by concurrency | 1: 195.83 / 10: 231.85 / 40: 178.92 | TODO | 1: 60.38 / 10: 458.25 / 40: 564.09 | 1: 253.10 / 10: 408.03 / 40: 404.99 | 1: 9.04 / 10: 101.95 / 40: 339.24 |
| Footprint | Observed memory / storage | TODO | TODO | TODO | TODO | TODO |

## Failed Or Skipped Runs

- CognoDB (benchmark): Connection was closed by server
