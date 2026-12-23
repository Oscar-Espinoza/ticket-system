// Every check, in parallel. The same script runs in three places:
//   npm run check:all            on your machine, before a push: everything, database tests included
//   npm run test:db [file…]      only the tests, against a fresh local database
//   npm run deploy               on Vercel (vercel.json): the checks without the database tests, then
//                                the build, and only if all of that passed, the production migration
// CI runs check:all. Database tests get their own new database on the local
// Postgres (:5433, started with Docker if nothing answers), migrated from zero
// and dropped at the end, so runs never share data or need setting up.
import { spawn } from 'node:child_process';
import pg from 'pg';

const [mode = 'all', ...testArgs] = process.argv.slice(2);
const deploying = mode === 'deploy';
const started = performance.now();
const seconds = (since) => ((performance.now() - since) / 1000).toFixed(1);

function run(label, command, env = checkEnv) {
  const since = performance.now();
  const [cmd, ...args] = command;
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        console.log(`✓ ${label} (${seconds(since)}s)`);
        return resolve(out);
      }
      console.error(`✗ ${label} failed (${seconds(since)}s, exit ${code}):\n${out}`);
      reject(new Error(label));
    });
  });
}

/** Waits for all of them, so one failure does not hide another. */
async function all(...jobs) {
  const failed = (await Promise.allSettled(jobs)).filter((job) => job.status === 'rejected');
  if (failed.length) throw new Error(failed.map((job) => job.reason.message).join(', '));
}

const dummy = {
  DATABASE_URL: 'postgres://build:build@localhost:5432/build',
  DATABASE_DRIVER: 'pg',
  BETTER_AUTH_SECRET: 'check-only-dummy-secret-not-used-anywhere',
  BETTER_AUTH_URL: 'http://localhost:3000',
  PUBLIC_APP_URL: 'http://localhost:3000',
};
// The checks never see the real settings: on Vercel those are production's.
const checkEnv = {
  ...Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'CI', 'NODE_OPTIONS'].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : []))),
  ...dummy,
};
const buildEnv = deploying ? process.env : { ...process.env, ...dummy };

async function freshDatabase() {
  const server = new URL(process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5433/postgres');
  if (!['localhost', '127.0.0.1'].includes(server.hostname)) throw new Error('TEST_DATABASE_URL must be on this machine');
  const serverUrl = server.href;
  const name = `check_${process.pid}_${Date.now()}`;
  const admin = async (query) => {
    const client = new pg.Client({ connectionString: serverUrl });
    await client.connect();
    await client.query(query).finally(() => client.end());
  };
  const create = () => admin(`create database ${name}`);
  await create().catch(async (err) => {
    if (process.env.TEST_DATABASE_URL || !/ECONNREFUSED/.test(`${err.code} ${err.message}`)) throw err;
    const docker = 'docker start ticket-system-pg-5433 || docker run -d --name ticket-system-pg-5433 -p 127.0.0.1:5433:5432 -e POSTGRES_PASSWORD=postgres postgres:17-alpine';
    await run('start Postgres on :5433', ['sh', '-c', docker], process.env);
    for (let left = 40; ; left--) {
      const error = await create().then(() => null, (e) => e);
      if (!error) break;
      if (!left) throw error;
      await new Promise((r) => setTimeout(r, 500));
    }
  });
  server.pathname = `/${name}`;
  const env = { ...checkEnv, DATABASE_URL: server.href, LOCAL_DB_TESTS: '1' };
  return { env, drop: () => admin(`drop database if exists ${name} with (force)`) };
}

async function databaseTests(ready) {
  const { env, drop } = await freshDatabase();
  try {
    await run('migrations from zero', ['node', 'scripts/migrate.mjs'], env);
    await ready;
    await run('tests', ['npx', 'vitest', 'run', ...testArgs], env);
  } finally {
    await drop();
  }
}

try {
  if (mode === 'tests') {
    await databaseTests();
  } else {
    const prepared = all(
      run('svelte-kit sync', ['npx', 'svelte-kit', 'sync']),
      run('translations', ['node', 'scripts/i18n-compile.mjs']),
      run('MCP cards', ['npx', 'vite', 'build', '-c', 'vite.mcp-ui.config.ts'], buildEnv),
    );
    const build = () => run('build', ['npx', 'vite', 'build'], buildEnv);
    await all(
      prepared.then(() => all(
        run('types', ['npx', 'svelte-check', '--tsconfig', './tsconfig.json', '--threshold', 'error', '--incremental']),
        run('lint', ['npx', 'eslint', '--cache', '--cache-strategy', 'content', '--cache-location', '.svelte-kit/.eslintcache', '--concurrency', 'auto']),
        ...(deploying ? [run('tests without a database', ['npx', 'vitest', 'run', '--exclude', 'src/tests/{local-db,mcp}/**'])] : [build()]),
      )),
      ...(deploying ? [] : [databaseTests(prepared)]),
      run('generated actions are current', ['node', 'scripts/gen-remote-actions.mjs', '--check']),
      run('migrations are safe for a live database', ['node', 'scripts/check-migrations.mjs']),
      run('schema has its migration', ['npx', 'drizzle-kit', 'generate']).then((out) => {
        if (!out.includes('No schema changes')) throw new Error('src/db/schema.ts changed: review the migration just written to src/db/migrations');
      }),
    );
    if (deploying) {
      await build();
      if (process.env.VERCEL_ENV === 'production') await run('migrate production', ['node', 'scripts/migrate.mjs'], process.env);
    }
  }
  console.log(`\nAll passed in ${seconds(started)}s.`);
} catch (err) {
  console.error(`\nFailed after ${seconds(started)}s: ${err.message}`);
  process.exitCode = 1;
}
