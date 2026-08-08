/**
 * test-connections.ts
 *
 * Checks connectivity for database targets independently.
 */

import neo4j from 'neo4j-driver';
import { config } from './src/config';

function maskHost(host: string): string {
  const parts = host.split('.');
  if (parts.length < 2) return host;
  return parts[0].slice(0, 6) + '***.' + parts.slice(1).join('.');
}

async function testBoltConnection(
  name: string,
  uri: string,
  user: string,
  pass: string,
  timeoutMs = 8000
): Promise<void> {
  const cleanUri = uri.trim();
  if (!cleanUri) throw new Error(`URI not configured for ${name}`);

  let driver: any = null;
  let session: any = null;

  const run = async () => {
    driver = neo4j.driver(cleanUri, neo4j.auth.basic(user || '', pass || ''));
    session = driver.session();
    await driver.verifyConnectivity();
    await session.run('RETURN 1 AS ping');
  };

  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`Timed out after ${timeoutMs / 1000}s`)), timeoutMs)
  );

  try {
    await Promise.race([run(), timeout]);
  } finally {
    try { if (session) await session.close(); } catch {}
    try { if (driver) await driver.close(); } catch {}
  }
}

interface CheckResult {
  name: string;
  protocol: string;
  status: 'CONNECTED' | 'FAILED' | 'SKIPPED';
  latencyMs?: number;
  error?: string;
}

async function check(
  name: string,
  protocol: string,
  fn: () => Promise<void>
): Promise<CheckResult> {
  process.stdout.write(`  [${protocol.padEnd(6)}] ${name.padEnd(14)} `);

  const start = performance.now();
  try {
    await fn();
    const ms = parseFloat((performance.now() - start).toFixed(2));
    console.log(`[OK] CONNECTED (${ms}ms)`);
    return { name, protocol, status: 'CONNECTED', latencyMs: ms };
  } catch (err: any) {
    const msg: string = err?.message ?? String(err);
    let hint =
      msg.includes('WRONGPASS') || msg.includes('invalid username-password') || msg.includes('NOAUTH') || msg.includes('Unauthorized') || msg.includes('authentication')
        ? `AUTH ERROR - wrong username/password. Check ${name.toUpperCase().replace(/ /g, '_')}_PASSWORD in .env`
      : msg.includes('ETIMEDOUT') || msg.includes('Timed out') || msg.includes('timeout')
        ? `TIMEOUT - host unreachable or wrong port`
      : msg.includes('ECONNREFUSED')
        ? `REFUSED - nothing listening. Is the service running?`
      : msg.includes('ENOTFOUND') || msg.includes('getaddrinfo')
        ? `DNS ERROR - hostname not found. Check the URI in .env`
      : msg.includes('not configured')
        ? msg
      : msg.slice(0, 100);

    console.log(`[FAIL] FAILED`);
    console.log(`         Detail: ${hint}`);
    return { name, protocol, status: 'FAILED', error: hint };
  }
}

async function main() {
  console.log('\n====================================================');
  console.log('Graph Database Connection Diagnostics');
  console.log('====================================================\n');
  console.log('  Protocol Database        Result\n');

  const results: CheckResult[] = [];

  results.push(
    await check('Neo4j AuraDB', 'Bolt', () =>
      testBoltConnection('Neo4j AuraDB', config.neo4j, config.neo4jUsername, config.neo4jPassword)
    )
  );

  results.push(
    await check('Memgraph', 'Bolt', () =>
      testBoltConnection('Memgraph', config.Memgraph, config.memgraphUsername, config.memgraphPassword)
    )
  );

  console.log('\n====================================================');
  console.log('Results Summary\n');
  for (const r of results) {
    const tag = r.status === 'CONNECTED' ? '[OK]  ' : '[FAIL]';
    const latency = r.latencyMs !== undefined ? ` - ${r.latencyMs}ms` : '';
    console.log(`  ${tag} ${r.name.padEnd(16)} ${r.status}${latency}`);
    if (r.error) console.log(`         Fix: ${r.error}`);
  }

  const ok = results.filter((r) => r.status === 'CONNECTED').length;
  console.log(`\n  ${ok}/${results.length} databases connected successfully.\n`);
}

main().catch((err) => {
  console.error('\nFatal error:', err);
  process.exit(1);
});