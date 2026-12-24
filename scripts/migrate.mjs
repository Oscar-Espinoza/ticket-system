// Apply src/db/migrations to DATABASE_URL. Picks the driver like src/lib/db.ts:
// Neon (a *.neon.tech host, or a plain Postgres behind the local Neon proxy
// when NEON_PROXY_HOST is set) or node-postgres for any other Postgres;
// DATABASE_DRIVER=neon|pg forces one. Self-hosted images don't need this: the
// app migrates on start (SELF_HOSTED=true, src/lib/selfhost/boot.ts).
// Usage: node scripts/migrate.mjs   (reads .env.local when present)

// The opt-in for a hosted database counts only from the real environment.
const realEnv = { ...process.env };

// Load .env.local / .env like the app does in dev (real env vars win).
for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(file);
  } catch {
    // missing file is fine
  }
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

// A hosted DATABASE_URL (typically the one in .env.local) is refused unless this
// is a Vercel build or DRIZZLE_ALLOW_REMOTE=1 is set in the shell (a5cad2a).
const { migrationTargetAllowed } = await import('../src/tests/local-db/guard.ts');
if (!migrationTargetAllowed(process.env, realEnv)) {
  console.error(
    'db:migrate refused: DATABASE_URL does not point at this machine. ' +
      'Use a local database (DATABASE_URL=postgres://postgres:postgres@localhost:5433/main npm run db:migrate), ' +
      'or set DRIZZLE_ALLOW_REMOTE=1 in the shell to really migrate a hosted database (an env file cannot set it). ' +
      'Vercel production builds migrate on their own.',
  );
  process.exit(1);
}

function resolveDriver() {
  const forced = process.env.DATABASE_DRIVER?.trim().toLowerCase();
  if (forced === 'neon' || forced === 'pg') return forced;
  if (forced) throw new Error(`DATABASE_DRIVER must be "neon" or "pg", got "${process.env.DATABASE_DRIVER}".`);
  if (process.env.NEON_PROXY_HOST) return 'neon';
  try {
    return new URL(url).hostname.toLowerCase().endsWith('.neon.tech') ? 'neon' : 'pg';
  } catch {
    return 'pg';
  }
}

const driver = resolveDriver();
const migrationsFolder = new URL('../src/db/migrations', import.meta.url).pathname;

async function connect() {
  if (driver === 'pg') {
    const { default: pg } = await import('pg');
    const { drizzle } = await import('drizzle-orm/node-postgres');
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    const pool = new pg.Pool({ connectionString: url });
    return { pool, run: () => migrate(drizzle({ client: pool }), { migrationsFolder }) };
  }
  const { neonConfig, Pool } = await import('@neondatabase/serverless');
  const { drizzle } = await import('drizzle-orm/neon-serverless');
  const { migrate } = await import('drizzle-orm/neon-serverless/migrator');
  const proxyHost = process.env.NEON_PROXY_HOST;
  if (proxyHost) {
    neonConfig.wsProxy = () => `${proxyHost}/v2`;
    neonConfig.useSecureWebSocket = false;
    neonConfig.pipelineTLS = false;
    neonConfig.pipelineConnect = false;
  }
  const pool = new Pool({ connectionString: url });
  return { pool, run: () => migrate(drizzle({ client: pool }), { migrationsFolder }) };
}

// Two releases can migrate at once: the second waits here for the first, then
// finds nothing left to do. Same key as src/lib/selfhost/boot.ts. The lock lives
// in an open transaction, because a pooled connection (PgBouncer) would keep a
// session lock after we are gone and block every later release.
const MIGRATE_LOCK = 7_204_101;
async function oneAtATime(pool, run) {
  const lock = await pool.connect();
  lock.on('error', () => undefined); // a lost connection also fails the query below
  try {
    await lock.query('begin');
    await lock.query("set local lock_timeout = '5min'");
    await lock.query('set local idle_in_transaction_session_timeout = 0'); // it waits idle while run() works
    await lock.query('select pg_advisory_xact_lock($1)', [MIGRATE_LOCK]);
    await run();
    await lock.query('commit');
  } finally {
    lock.release(true);
  }
}

// The database (or its proxy) may still be starting.
for (let attempt = 1; ; attempt++) {
  const { pool, run } = await connect();
  try {
    await oneAtATime(pool, run);
    console.log(`Migrations applied (${driver}).`);
    break;
  } catch (err) {
    const code = err?.cause?.code ?? err?.code;
    const message = String(err?.cause?.message ?? err?.message ?? '');
    const transient =
      ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', '57P03'].includes(code) ||
      /Connection terminated/i.test(message) || // Postgres restarting during first init
      err?.type === 'error';
    if (!transient || attempt >= 15) throw err;
    console.log(`Database not reachable yet (${code ?? message}); retrying…`);
    await new Promise((r) => setTimeout(r, 2000));
  } finally {
    await pool.end().catch(() => undefined);
  }
}
