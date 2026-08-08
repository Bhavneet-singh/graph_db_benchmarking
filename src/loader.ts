import { createReadStream, existsSync } from 'node:fs';
import { parse } from 'csv-parse';
import neo4j from 'neo4j-driver';

function streamCsv(filePath: string) {
  if (!existsSync(filePath)) throw new Error(`CSV file not found: ${filePath}`);
  const parser = parse({ columns: true, trim: true, skip_empty_lines: true, relax_column_count: true, relax_quotes: true });
  createReadStream(filePath, { encoding: 'utf8' }).pipe(parser);
  return parser;
}

async function insertBatches(
  session: any,
  filePath: string,
  query: string,
  mapRow: (row: Record<string, string>) => any,
  batchSize: number
): Promise<number> {
  let inserted = 0;
  let batch: any[] = [];
  for await (const row of streamCsv(filePath)) {
    const mapped = mapRow(row);
    if (mapped === undefined) continue;
    batch.push(mapped);
    if (batch.length >= batchSize) {
      await session.run(query, { rows: batch });
      inserted += batch.length;
      batch = [];
    }
  }
  if (batch.length > 0) {
    await session.run(query, { rows: batch });
    inserted += batch.length;
  }
  return inserted;
}

function toCount(value: any): number {
  return typeof value === 'number' ? value : value.toNumber();
}

export async function loadDataset(
  uri: string,
  user: string,
  pass: string,
  nodesFilePath: string,
  relationsFilePath: string,
  batchSize: number
) {
  const driver = neo4j.driver(uri, neo4j.auth.basic(user, pass));
  const session = driver.session();

    const startTime = performance.now();
    try {
      let t = performance.now();
    const nodes = await insertBatches(
      session,
      nodesFilePath,
      'UNWIND $rows AS row MERGE (n:User {id: toInteger(row.user_id)})',
      (row) => ({ user_id: row.user_id }),
      batchSize
    );
    const nodeTimeSec = (performance.now() - t) / 1000;
    const nodeRate = Math.round(nodes / Math.max(nodeTimeSec, 0.001));
    console.log(`Loaded ${nodes.toLocaleString()} nodes in ${nodeTimeSec.toFixed(2)}s (${nodeRate.toLocaleString()} nodes/sec)`);

    t = performance.now();
    await session.run('CREATE INDEX user_id IF NOT EXISTS FOR (n:User) ON (n.id)');
    console.log(`Created index on :User(id) in ${((performance.now() - t) / 1000).toFixed(2)}s`);

    t = performance.now();
    const edges = await insertBatches(
      session,
      relationsFilePath,
      `UNWIND $rows AS row
       MATCH (a:User {id: toInteger(row.source)})
       MATCH (b:User {id: toInteger(row.target)})
       CREATE (a)-[:FRIENDS]->(b)`,
      (row) => ({ source: row.source, target: row.target }),
      batchSize
    );
    const edgeTimeSec = (performance.now() - t) / 1000;
    const edgeRate = Math.round(edges / Math.max(edgeTimeSec, 0.001));
    console.log(`Loaded ${edges.toLocaleString()} relationships in ${edgeTimeSec.toFixed(2)}s (${edgeRate.toLocaleString()} relationships/sec)`);

    const totalSec = (performance.now() - startTime) / 1000;
    const dbNodes = toCount((await session.run('MATCH (n:User) RETURN count(n) AS c')).records[0].get('c'));
    const dbEdges = toCount((await session.run('MATCH ()-[r:FRIENDS]->() RETURN count(r) AS c')).records[0].get('c'));
    console.log(`Verified DB totals: ${dbNodes.toLocaleString()} nodes, ${dbEdges.toLocaleString()} edges (Total load time: ${totalSec.toFixed(2)}s)`);

    return {
      nodesLoaded: dbNodes,
      edgesLoaded: dbEdges,
      nodeIngestRate: nodeRate,
      edgeIngestRate: edgeRate,
      totalLoadTimeSec: totalSec,
    };
  } finally {
    await session.close();
    await driver.close();
  }
}
