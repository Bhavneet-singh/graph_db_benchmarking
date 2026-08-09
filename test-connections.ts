/**
 * test-connections.ts
 *
 * Checks connectivity for database targets independently.
 */

import neo4j from 'neo4j-driver';
import { Socket } from 'node:net';
import { configuredTargets, type BenchmarkTarget } from './src/config';

function maskHost(host: string): string {
  const parts = host.split('.');
  if (parts.length < 2) return host;
  return parts[0].slice(0, 6) + '***.' + parts.slice(1).join('.');
}

function hostFromUri(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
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

async function testArangoConnection(target: BenchmarkTarget, timeoutMs = 8000): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${target.uri.replace(/\/$/, '')}/_api/version`, {
      signal: controller.signal,
      headers: {
        Authorization: `Basic ${Buffer.from(`${target.user}:${target.pass}`).toString('base64')}`,
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } finally {
    clearTimeout(timeout);
  }
}

async function testFalkorConnection(target: BenchmarkTarget, timeoutMs = 8000): Promise<void> {
  const parsed = new URL(target.uri);
  const port = Number(parsed.port || 6379);
  const host = parsed.hostname || 'localhost';
  const socket = new Socket();

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs / 1000}s`)), timeoutMs);
    socket.once('error', reject);
    socket.connect(port, host, () => {
      clearTimeout(timeout);
      socket.off('error', reject);
      resolve();
    });
  });

  socket.destroy();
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

  for (const target of configuredTargets) {
    const host = maskHost(hostFromUri(target.uri));
    const protocol = target.kind === 'arango' ? 'HTTP' : target.kind === 'falkor' ? 'Redis' : 'Bolt';
    results.push(
      await check(`${target.name} (${host})`, protocol, () =>
        target.kind === 'arango'
          ? testArangoConnection(target)
          : target.kind === 'falkor'
            ? testFalkorConnection(target)
            : testBoltConnection(target.name, target.uri, target.user, target.pass)
      )
    );
  }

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
