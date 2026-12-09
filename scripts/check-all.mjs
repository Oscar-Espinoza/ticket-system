// Fast full local check: runs shared prep once (svelte-kit sync, i18n-compile,
// build:mcp-ui), then runs type-check, lint, tests, and production build in
// parallel on separate cores.
import { spawn } from 'node:child_process';

function run(label, cmd, args, env = process.env) {
  const t0 = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      const sec = ((performance.now() - t0) / 1000).toFixed(2);
      if (code === 0) {
        console.log(`✓ ${label} (${sec}s)`);
        resolve({ label, sec: Number(sec) });
      } else {
        console.error(`✗ ${label} failed (${sec}s, exit ${code}):\n${out}`);
        reject(new Error(`${label} failed with exit ${code}`));
      }
    });
  });
}

const totalStart = performance.now();
const buildEnv = {
  ...process.env,
  DATABASE_URL: process.env.DATABASE_URL || 'postgres://build:build@localhost:5432/build',
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || 'ci-only-dummy-secret-not-used-anywhere',
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL || 'http://localhost:3000',
  PUBLIC_APP_URL: process.env.PUBLIC_APP_URL || 'http://localhost:3000',
};

// Prep: sync SvelteKit types/routes, compile i18n if stale, build MCP UI bundle.
await Promise.all([
  run('svelte-kit sync', 'npx', ['svelte-kit', 'sync']),
  run('i18n:compile', 'node', ['scripts/i18n-compile.mjs']),
  run('build:mcp-ui', 'npx', ['vite', 'build', '-c', 'vite.mcp-ui.config.ts']),
]);

// Main wave: run independent checks concurrently.
const testArgs = process.env.LOCAL_DB_TESTS === '1' ? ['vitest', 'run'] : ['vitest', 'run', 'src/tests/*.test.ts'];
const tasks = [
  run('svelte-check', 'npx', ['svelte-check', '--tsconfig', './tsconfig.json', '--threshold', 'error', '--incremental']),
  run('eslint', 'npx', ['eslint', '--cache', '--cache-location', '.svelte-kit/.eslintcache', '--concurrency', 'auto']),
  run('vitest', 'npx', testArgs, buildEnv),
  run('vite build', 'npx', ['vite', 'build'], buildEnv),
];

const results = await Promise.allSettled(tasks);
const failed = results.filter((r) => r.status === 'rejected');
const wall = ((performance.now() - totalStart) / 1000).toFixed(2);
console.log(`\nFull check finished in ${wall}s (${failed.length} failed).`);
if (failed.length > 0) process.exit(1);
