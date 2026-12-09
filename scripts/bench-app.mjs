// Repeatable Phase 2 app speed benchmark:
//   - Seeds a deterministic fixture (user, workspace, 2 projects, 60 issues,
//     comments, labels, cycle, notifications, API key) in local Postgres only.
//   - Starts a local app server (`node build` by default, or `vite dev` with --dev).
//   - Measures:
//       1) JS bundle size (total client JS, largest chunk, per-page initial JS shipped)
//       2) Busiest pages' load latency (p50 / p95 over N warmed requests)
//       3) Main REST API, GraphQL, and MCP endpoint latency (p50 / p95)
// Usage:
//   DATABASE_URL=postgres://postgres:postgres@localhost:5433/main node scripts/bench-app.mjs [--out path.json] [--dev] [--runs 30]
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const useDev = args.includes('--dev');
const runs = Number(flag('--runs', '30'));
const outPath = flag('--out', '');
const PORT = Number(flag('--port', '3000'));
const BASE = `http://localhost:${PORT}`;
const DB_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5433/main';

// Local-only DB safety guard.
const dbHost = new URL(DB_URL).hostname;
if (!['localhost', '127.0.0.1', '::1'].includes(dbHost)) {
  console.error(`Refusing to benchmark against non-local database host: ${dbHost}`);
  process.exit(1);
}

const BENCH_EMAIL = 'bench-user@bench.local';
const BENCH_PASSWORD = 'bench-password-1234';
const BENCH_API_KEY = 'lc_bench_deterministic_api_key_0000000000000001';
const BENCH_API_HASH = createHash('sha256').update(BENCH_API_KEY).digest('hex');

async function waitForServer(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // Server still booting.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server at ${url} did not become ready within ${timeoutMs}ms`);
}

async function getSessionCookie() {
  const origin = BASE;
  let res = await fetch(`${BASE}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email: BENCH_EMAIL, password: BENCH_PASSWORD }),
  });
  if (!res.ok) {
    res = await fetch(`${BASE}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: BENCH_EMAIL, password: BENCH_PASSWORD, name: 'Bench User' }),
    });
  }
  if (!res.ok) throw new Error(`Auth failed: ${res.status} ${await res.text()}`);
  const cookies = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const body = await res.json();
  return { cookie: cookies, userId: body.user.id };
}

async function seedFixture(userId) {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    const now = new Date();
    const wsId = '00000000-0000-4000-8000-000000000100';
    const projId = '00000000-0000-4000-8000-000000000200';
    const proj2Id = '00000000-0000-4000-8000-000000000201';
    const key = 'BNCH';

    await client.query(
      `insert into "workspace" (id, name, slug, owner_id, ai_connectors_allowed, created_at, updated_at)
       values ($1, 'Bench Workspace', 'bench-ws', $2, true, $3, $3) on conflict (id) do nothing`,
      [wsId, userId, now],
    );
    await client.query(
      `insert into "workspace_member" (id, workspace_id, user_id, role, created_at)
       values ('00000000-0000-4000-8000-000000000101', $1, $2, 'owner', $3) on conflict (id) do nothing`,
      [wsId, userId, now],
    );

    for (const [id, name, tk] of [[projId, 'Bench Core', key], [proj2Id, 'Bench Mobile', 'BNM']]) {
      await client.query(
        `insert into "project" (id, name, ticket_key, ticket_counter, owner_id, workspace_id, created_at, updated_at)
         values ($1, $2, $3, 60, $4, $5, $6, $6) on conflict (id) do nothing`,
        [id, name, tk, userId, wsId, now],
      );
      await client.query(
        `insert into "project_member" (id, project_id, user_id, role, created_at)
         values ($1, $2, $3, 'owner', $4) on conflict (id) do nothing`,
        [`pm-${id.slice(-4)}`, id, userId, now],
      );
    }

    const states = [
      ['00000000-0000-4000-8000-000000000301', 'Backlog', 'backlog', '#999999', 0],
      ['00000000-0000-4000-8000-000000000302', 'Todo', 'unstarted', '#666666', 1],
      ['00000000-0000-4000-8000-000000000303', 'In Progress', 'started', '#f59e0b', 2],
      ['00000000-0000-4000-8000-000000000304', 'Done', 'completed', '#10b981', 3],
      ['00000000-0000-4000-8000-000000000305', 'Canceled', 'canceled', '#ef4444', 4],
    ];
    for (const [id, name, type, color, pos] of states) {
      await client.query(
        `insert into "workflow_state" (id, project_id, name, type, color, position, created_at)
         values ($1, $2, $3, $4, $5, $6, $7) on conflict (id) do nothing`,
        [id, projId, name, type, color, pos, now],
      );
    }
    const labelIds = ['bug', 'perf', 'ui', 'api', 'docs'].map((name, i) => ({
      id: `00000000-0000-4000-8000-00000000040${i}`,
      name,
      color: ['#ef4444', '#f59e0b', '#3b82f6', '#8b5cf6', '#10b981'][i],
    }));
    for (const l of labelIds) {
      await client.query(
        `insert into "label" (id, project_id, name, color, created_at) values ($1, $2, $3, $4, $5) on conflict (id) do nothing`,
        [l.id, projId, l.name, l.color, now],
      );
    }

    const cycleId = '00000000-0000-4000-8000-000000000500';
    await client.query(
      `insert into "cycle" (id, project_id, number, name, starts_at, ends_at, created_at)
       values ($1, $2, 1, 'Bench Cycle 1', $3, $4, $5) on conflict (id) do nothing`,
      [cycleId, projId, new Date(now.getTime() - 3 * 86_400_000), new Date(now.getTime() + 11 * 86_400_000), now],
    );

    const priorities = ['urgent', 'high', 'medium', 'low', 'none'];
    for (let i = 1; i <= 60; i++) {
      const tid = `00000000-0000-4000-8000-000000001${String(i).padStart(3, '0')}`;
      const stateId = states[i % states.length][0];
      const priority = priorities[i % priorities.length];
      await client.query(
        `insert into "ticket" (id, project_id, ticket_number, title, description, state_id, priority, assignee_id, creator_id, cycle_id, sort_order, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $11, $11) on conflict (id) do nothing`,
        [tid, projId, i, `Bench issue #${i}: optimize query pipeline`, `Detailed description for bench issue ${i} with **markdown** and \`code\` snippets for searchbenchtoken.`, stateId, priority, userId, i <= 30 ? cycleId : null, i * 1000, now],
      );
      await client.query(
        `insert into "issue_label" (ticket_id, label_id) values ($1, $2) on conflict do nothing`,
        [tid, labelIds[i % labelIds.length].id],
      );
    }

    const firstTicketId = '00000000-0000-4000-8000-000000001001';
    for (let c = 1; c <= 15; c++) {
      const cid = `00000000-0000-4000-8000-000000002${String(c).padStart(3, '0')}`;
      await client.query(
        `insert into "comment" (id, ticket_id, author_id, body, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $5) on conflict (id) do nothing`,
        [cid, firstTicketId, userId, `Benchmark comment #${c} discussing latency and throughput.`, new Date(now.getTime() - (20 - c) * 60_000)],
      );
    }
    for (let n = 1; n <= 12; n++) {
      const nid = `00000000-0000-4000-8000-000000003${String(n).padStart(3, '0')}`;
      await client.query(
        `insert into "notification" (id, user_id, project_id, ticket_id, type, actor_id, data, created_at)
         values ($1, $2, $3, $4, 'assigned', $2, $5::jsonb, $6) on conflict (id) do nothing`,
        [nid, userId, projId, `00000000-0000-4000-8000-000000001${String(n).padStart(3, '0')}`, JSON.stringify({ key: `${key}-${n}`, title: `Bench issue #${n}` }), now],
      );
    }

    await client.query(
      `insert into "api_key" (id, user_id, name, prefix, key_hash, created_at)
       values ('00000000-0000-4000-8000-000000009001', $1, 'bench', $2, $3, $4) on conflict (id) do nothing`,
      [userId, BENCH_API_KEY.slice(0, 10), BENCH_API_HASH, now],
    );

    return { projId, issueKey: `${key}-1` };
  } finally {
    await client.end();
  }
}

function measureBundleStats() {
  const root = '.svelte-kit/output/client/_app/immutable';
  if (!existsSync(root)) return null;
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.js')) files.push({ path: p.replace('.svelte-kit/output/client/', ''), bytes: statSync(p).size });
    }
  };
  walk(root);
  files.sort((a, b) => b.bytes - a.bytes);
  return {
    totalJsBytes: files.reduce((s, f) => s + f.bytes, 0),
    chunkCount: files.length,
    largestChunk: files[0],
    top5Chunks: files.slice(0, 5),
  };
}

function parsePreloadedJsBytes(html) {
  const clientDir = '.svelte-kit/output/client';
  if (!existsSync(clientDir)) return null;
  const matches = new Set();
  for (const m of html.matchAll(/(?:href|src)=["']([^"']*_app\/immutable\/[^"']+\.js)["']/g)) {
    const idx = m[1].indexOf('_app/immutable/');
    if (idx >= 0) matches.add(m[1].slice(idx));
  }
  // Follow static imports transitively inside immutable entry chunks.
  const queue = [...matches];
  const seen = new Set(matches);
  while (queue.length) {
    const rel = queue.pop();
    const abs = join(clientDir, rel);
    if (!existsSync(abs)) continue;
    const src = readFileSync(abs, 'utf8');
    const dir = rel.slice(0, rel.lastIndexOf('/'));
    for (const m of src.matchAll(/(?:from|import)\s*["'](\.\.?\/[^"']+\.js)["']/g)) {
      const next = join(dir, m[1]).replace(/\\/g, '/');
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  let bytes = 0;
  for (const rel of seen) {
    const abs = join(clientDir, rel);
    if (existsSync(abs)) bytes += statSync(abs).size;
  }
  return { files: seen.size, bytes };
}

function pct(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function benchRequest(label, fn, iterations = runs) {
  // Warmup
  for (let i = 0; i < 3; i++) {
    const r = await fn();
    if (!r.ok) throw new Error(`${label} warmup failed: ${r.status} ${(await r.text()).slice(0, 200)}`);
    await r.text();
  }
  const times = [];
  let sampleBody = '';
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    const r = await fn();
    const body = await r.text();
    const dt = performance.now() - t0;
    if (!r.ok) throw new Error(`${label} failed on iter ${i}: ${r.status} ${body.slice(0, 200)}`);
    if (i === 0) sampleBody = body;
    times.push(dt);
  }
  times.sort((a, b) => a - b);
  return {
    label,
    p50Ms: pct(times, 50),
    p95Ms: pct(times, 95),
    minMs: Number(times[0].toFixed(2)),
    bytes: Buffer.byteLength(sampleBody),
    sampleBody,
  };
}

// Launch local server.
const serverEnv = {
  ...process.env,
  PORT: String(PORT),
  HOST: '127.0.0.1',
  DATABASE_DRIVER: 'pg',
  DATABASE_URL: DB_URL,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || 'ci-only-dummy-secret-not-used-anywhere',
  BETTER_AUTH_URL: BASE,
  PUBLIC_APP_URL: BASE,
  MCP_RATE_LIMIT_PER_MINUTE: '0',
};
const serverCmd = useDev
  ? ['npx', ['vite', 'dev', '--port', String(PORT), '--host', '127.0.0.1']]
  : ['node', ['build']];
const server = spawn(serverCmd[0], serverCmd[1], { env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let serverStderr = '';
server.stderr.on('data', (d) => (serverStderr += d.toString()));

try {
  await waitForServer(BASE);
  const { cookie, userId } = await getSessionCookie();
  const { projId, issueKey } = await seedFixture(userId);

  const pageHeaders = { cookie };
  const apiHeaders = { authorization: `Bearer ${BENCH_API_KEY}`, 'content-type': 'application/json' };
  const mcpHeaders = {
    authorization: `Bearer ${BENCH_API_KEY}`,
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': '2025-06-18',
  };
  let rpcId = 0;
  const mcpBody = (method, params) => JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, ...(params && { params }) });

  const pages = [];
  for (const [name, path] of [
    ['page:/dashboard', '/dashboard'],
    ['page:/dashboard/projects/[id]', `/dashboard/projects/${projId}`],
    ['page:/dashboard/projects/[id]/issues/[key]', `/dashboard/projects/${projId}/issues/${issueKey}`],
    ['page:/dashboard/my-issues', '/dashboard/my-issues'],
    ['page:/dashboard/inbox', '/dashboard/inbox'],
  ]) {
    const res = await benchRequest(name, () => fetch(`${BASE}${path}`, { headers: pageHeaders }));
    const js = useDev ? null : parsePreloadedJsBytes(res.sampleBody);
    pages.push({ label: res.label, p50Ms: res.p50Ms, p95Ms: res.p95Ms, htmlBytes: res.bytes, initialJsBytes: js?.bytes ?? null, initialJsFiles: js?.files ?? null });
  }

  const apis = [];
  for (const [name, fn] of [
    ['api:GET /api/v1/projects', () => fetch(`${BASE}/api/v1/projects`, { headers: apiHeaders })],
    ['api:GET /api/v1/projects/[id]/issues', () => fetch(`${BASE}/api/v1/projects/${projId}/issues`, { headers: apiHeaders })],
    ['api:GET /api/v1/issues/[key]', () => fetch(`${BASE}/api/v1/issues/${issueKey}`, { headers: apiHeaders })],
    ['api:POST /api/graphql (issues)', () => fetch(`${BASE}/api/graphql`, { method: 'POST', headers: apiHeaders, body: JSON.stringify({ query: `{ issues(projectId: "${projId}") { nodes { id key title state { name } } } }` }) })],
    ['mcp:tools/list', () => fetch(`${BASE}/mcp`, { method: 'POST', headers: mcpHeaders, body: mcpBody('tools/list') })],
    ['mcp:list_issues', () => fetch(`${BASE}/mcp`, { method: 'POST', headers: mcpHeaders, body: mcpBody('tools/call', { name: 'list_issues', arguments: { project: 'BNCH', limit: 20 } }) })],
    ['mcp:get_issue', () => fetch(`${BASE}/mcp`, { method: 'POST', headers: mcpHeaders, body: mcpBody('tools/call', { name: 'get_issue', arguments: { key: issueKey } }) })],
    ['mcp:search_issues', () => fetch(`${BASE}/mcp`, { method: 'POST', headers: mcpHeaders, body: mcpBody('tools/call', { name: 'search_issues', arguments: { query: 'searchbenchtoken', limit: 20 } }) })],
    ['mcp:my_work', () => fetch(`${BASE}/mcp`, { method: 'POST', headers: mcpHeaders, body: mcpBody('tools/call', { name: 'my_work', arguments: { limit: 20 } }) })],
  ]) {
    const res = await benchRequest(name, fn);
    apis.push({ label: res.label, p50Ms: res.p50Ms, p95Ms: res.p95Ms, responseBytes: res.bytes });
  }

  const bundle = measureBundleStats();
  const report = { mode: useDev ? 'dev' : 'build', runs, timestamp: new Date().toISOString(), bundle, pages, apis };

  console.log('\n=== BUNDLE STATS ===');
  if (bundle) {
    console.log(`Total client JS: ${(bundle.totalJsBytes / 1024).toFixed(1)} kB (${bundle.chunkCount} chunks)`);
    console.log(`Largest chunk:   ${(bundle.largestChunk.bytes / 1024).toFixed(1)} kB (${bundle.largestChunk.path})`);
  }
  console.log('\n=== PAGES ===');
  for (const p of pages) {
    const jsStr = p.initialJsBytes != null ? ` | initialJS=${(p.initialJsBytes / 1024).toFixed(1)} kB (${p.initialJsFiles} files)` : '';
    console.log(`${p.label.padEnd(44)} | p50=${String(p.p50Ms).padStart(6)}ms | p95=${String(p.p95Ms).padStart(6)}ms | html=${(p.htmlBytes / 1024).toFixed(1)} kB${jsStr}`);
  }
  console.log('\n=== API & MCP ===');
  for (const a of apis) {
    console.log(`${a.label.padEnd(44)} | p50=${String(a.p50Ms).padStart(6)}ms | p95=${String(a.p95Ms).padStart(6)}ms`);
  }

  if (outPath) {
    writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log(`\nSaved JSON report to ${outPath}`);
  }
} catch (err) {
  console.error(err);
  if (serverStderr) console.error('Server stderr:\n', serverStderr.slice(-1500));
  process.exitCode = 1;
} finally {
  try {
    process.kill(-server.pid, 'SIGKILL');
  } catch {
    server.kill('SIGKILL');
  }
}
