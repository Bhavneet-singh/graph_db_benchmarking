import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

console.log('====================================================');
console.log('Graph Database Benchmark Suite');
console.log('====================================================\n');

if (existsSync('./docker-compose.yml')) {
  console.log('[INFO] Checking Docker containers...');
  try {
    const dockerOutput = execSync('docker compose up -d', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    if (dockerOutput.trim()) {
      console.log(dockerOutput.trim());
    }
    console.log('[OK] Docker containers ready.\n');
  } catch (err: any) {
    console.log('[INFO] Docker Compose skipped or containers already running.\n');
  }
}

console.log('[INFO] Starting benchmark execution...\n');
const { main } = await import('./src/index');
await main();
