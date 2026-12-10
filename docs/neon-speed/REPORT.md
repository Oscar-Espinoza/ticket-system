# Speed, Tests & CI Report (`neon/speed-tests-ci`)

Branch `neon/speed-tests-ci` (branched from `main` at `1ea246a`), merged fast-forward into `main` and verified live on GitHub Actions.

---

## 1. Executive Scoreboard

| Area | Baseline | Floor (Initial) | Stretch Goal | After | Status |
|---|---:|---:|---:|---:|---|
| CI runs per merged PR | 2 (`pull_request` + `push`) | ≤ 1 | ≤ 1 | **≤ 1** (PR-merge `push` skipped; `cancel-in-progress: true`) | **Hit** |
| CI wall time (warm) | 278s–459s (median 356s) | < 150s (2.5m) | < 60s (1m) | **44s job wall time / 48s total incl. 4s queue** (live run `48440075511`: `static` **44s**, `tests` **44s** = **8.1x faster** than median) | **Hit (measured live)** |
| Test code size (`src/tests/**/*.ts`) | 10,031 lines (51 files) | ≤ 7,021 (-30%) | ≤ 4,012 (-60%) | **3,259 lines (23 files) = -67.5%** *(incl. workspace-removal regression test)* | **Hit** |
| Full local check (incl. `test:db`) | 107.33s (seq. sum) | faster | ≥ 5x (< 21.5s) | **18.40s (`pnpm check:all`) = 5.83x faster** (28.17s seq. = 3.81x) | **Hit** |
| Full local check (excl. `test:db`) | 89.98s (seq. sum) | faster | ≥ 5x (< 18.0s) | **17.85s (`pnpm check:all`) = 5.04x faster** (26.24s seq. = 3.43x) | **Hit** |
| App worst JS (`projects/[id]` initial JS) | 2,117.7 kB | ≥ 30% better | ≥ 3x (≤ 705.9 kB) | **703.8 kB = 3.01x smaller (-66.8%)** | **Hit** |
| App worst page (`projects/[id]` p50) | 47.06ms | ≥ 30% better | ≥ 3x (≤ 15.69ms) | **14.83ms = 3.17x faster (-68.5%)** | **Hit** |
| App worst search (`mcp:search_issues` p50) | 13.67ms | ≥ 30% better | ≥ 3x (≤ 4.56ms) | **4.35ms = 3.14x faster (-68.2%)** | **Hit** |
| App 2nd worst MCP (`mcp:get_issue` p50) | 11.02ms | ≥ 30% better | ≥ 3x (≤ 3.67ms) | **3.30ms = 3.34x faster (-70.1%)** | **Hit** |

*Live CI measured on GitHub Actions (`origin/main`, run [`48440075511`](https://github.com/Oscar-Espinoza/ticket-system/actions/runs/48440075511)).*

---

## 2. Before / After Tables

### 2.1 CI Pipeline (`.github/workflows/ci.yml`)

Repo visibility (`gh repo view --json isPrivate`): **public** (`Oscar-Espinoza/ticket-system`). Trigger policy keeps `pull_request`, `push` to `main`, and `workflow_dispatch` with `concurrency.cancel-in-progress: true`, adds `paths-ignore` for docs/markdown, and skips `push` runs whose head commit is a GitHub PR merge commit (`!startsWith(github.event.head_commit.message, 'Merge pull request #')`) so a merged PR runs CI at most once.

| Metric / Step | Baseline (`43810993579` / `43810123991`) | After (Live Run `48440075511`, Warm Cache) | Notes |
|---|---:|---:|---|
| Jobs per run | 2 redundant (`ci` + `neon-driver`) | **2 non-overlapping (`static` + `tests`)** | Zero duplicate steps; `static` skips Postgres container, `tests` dedicates 4 vCPUs to DB suites (broke the 80s 4-vCPU single-job ceiling) |
| Runs per merged PR | 2 (`pull_request` + `push`) | **1** | `if:` skips duplicate push-on-merge; direct pushes to `main` still run; `paths-ignore` skips docs-only changes |
| `node_modules` install | 25s + 21s (twice) | **3s** (cached) / ~14s (cold) | SHA-pinned `actions/cache@v4` keyed on `package-lock.json` |
| `static` job (`check` + `lint` + `build` + `schema`) | 158s–196s (bundled with tests) | **44s total** (`check` **20s**, `lint` **6s**, `build` **31s**, `schema` **2s**) | Incremental `.svelte-kit/.svelte-check` on compact 17-file `locale-modules`, content-hashed `eslint --cache-strategy content`, Rolldown-filtered `virtual-modules` build in `.svelte-kit/paraglide-build` |
| `tests` job (`pg` full suite + Neon smoke) | 275s–377s (`neon-driver` alone) | **44s total** (`pg vitest` **19s** — 18 files / 67 tests, `neon smoke` **6s** — 3/3 passed) | Neon proxy Docker pull overlaps with `pg vitest`; `test:db:neon` exercises both Neon WebSocket (`authDb`) and HTTP `db.batch` + `23505` |
| **Total wall time per CI run** | **278s–459s (median 356s)** | **44s job wall time (48s incl. queue)** | **8.1x faster** than median baseline (7.4x incl. queue) |

### 2.2 Local Timings

Measured sequentially on this machine (no overlapping runs) against local `postgres:17-alpine` on `localhost:5433/main` (`DATABASE_DRIVER=pg`), plus the parallel `pnpm check:all` runner.

| Command | Before | After | Improvement |
|---|---:|---:|---:|
| `pnpm check` (`svelte-kit sync && i18n-compile && svelte-check`) | 35.10s | **5.40s** | **6.50x faster** |
| `pnpm lint` (`eslint`) | 20.31s | **1.21s** | **16.79x faster** |
| `vitest run` (unit tests, `LOCAL_DB_TESTS` unset) | 13.32s *(2 timeouts)* | **3.93s** *(0 timeouts)* | **3.39x faster** |
| `vitest run` (all unit + `local-db` + `mcp`, `LOCAL_DB_TESTS=1`) | 30.67s *(unit 13.32s + `test:db` 17.35s)* | **5.86s** *(18 files, 66 tests; Vitest duration 4.67s)* | **5.23x faster** |
| `pnpm build` (`prebuild: build:mcp-ui` + `vite build`) | 21.25s | **15.70s** | **1.35x faster** |
| **Sequential sum (incl. `test:db`)** | **107.33s** | **28.17s** *(5.40 + 1.21 + 5.86 + 15.70)* | **3.81x faster** |
| **Parallel `pnpm check:all` (incl. `LOCAL_DB_TESTS=1`)** | **107.33s** | **18.40s** | **5.83x faster** |
| **Parallel `pnpm check:all` (excl. `test:db`)** | **89.98s** | **17.85s** | **5.04x faster** |

### 2.3 Test Suite Size

| Category | Before | After | Change |
|---|---:|---:|---:|
| Test files (`src/tests/**/*.test.ts`) | 46 files / 9,509 lines | **18 files / 2,912 lines** | **-60.9% files / -69.4% lines** |
| Test helpers (`src/tests/*.ts`, non-test) | 5 files / 522 lines | **5 files / 347 lines** | **-33.5% lines** |
| **Total TypeScript test code (`src/tests/**/*.ts`)** | **51 files / 10,031 lines** | **23 files / 3,259 lines** | **-54.9% files / -67.5% lines** |

### 2.4 Slowest Test Files (Top 10 Local `pg`)

| Rank | Before (File & Time) | After (File & Time) |
|---:|---|---|
| 1 | `src/tests/url-guard.test.ts` — 10,274ms *(timed out)* | `src/tests/local-db/email-auth-security.test.ts` — **1,931ms** (4 tests) |
| 2 | `src/tests/selfhost.test.ts` — 10,036ms *(timed out)* | `src/tests/local-db/email-verification-required.test.ts` — **948ms** (1 test) |
| 3 | `src/tests/local-db/account-claim.test.ts` — 3,969ms | `src/tests/local-db/concurrency-and-integrity.test.ts` — **890ms** (6 tests) |
| 4 | `src/tests/local-db/mcp-tools.test.ts` — 3,855ms | `src/tests/local-db/vcs-inbound.test.ts` — **782ms** (3 tests) |
| 5 | `src/tests/local-db/email-verification.test.ts` — 3,042ms | `src/tests/local-db/events-and-visibility.test.ts` — **754ms** (3 tests) |
| 6 | `src/tests/local-db/email-verification-required.test.ts` — 1,787ms | `src/tests/local-db/mcp-tools.test.ts` — **701ms** (5 tests) |
| 7 | `src/tests/local-db/vcs-inbound.test.ts` — 1,671ms | `src/tests/security-and-safety.test.ts` — **492ms** (8 tests) |
| 8 | `src/tests/local-db/moved-event-visibility.test.ts` — 1,311ms | `src/tests/mcp/auth.test.ts` — **453ms** (4 tests) |
| 9 | `src/tests/db-safety.test.ts` — 1,148ms | `src/tests/mcp/register.test.ts` — **451ms** (3 tests) |
| 10 | `src/tests/local-db/pr-link-concurrency.test.ts` — 1,084ms | `src/tests/access-and-tickets.test.ts` — **399ms** (8 tests) |

Vitest transform+import CPU overhead dropped from **446.7s** (unit + DB combined) to **49.99s** (**8.9x less**).

### 2.5 Phase 2: App Speed (`scripts/bench-app.mjs`)

Repeatable benchmark script: [scripts/bench-app.mjs](../../scripts/bench-app.mjs). Seeds a deterministic fixture (user, workspace, 2 projects, 60 issues, comments, labels, cycle, notifications, API key) into local Postgres and benchmarks both production (`node build`, 30 warmed requests) and dev (`vite dev`, 15 warmed requests).

#### Production Build (`node build`, 30 warmed runs)

| Metric | Before | After | Improvement |
|---|---:|---:|---:|
| Total client JS (all lazy + eager chunks) | 3,280.9 kB (325 chunks) | **3,374.5 kB (480 chunks)** | +2.9% (split overhead from lazy dynamic imports) |
| Largest single client chunk | 494.2 kB (`FDfxj5jf.js`) | **213.6 kB (`DcYhwjxZ2.js`)** | **2.31x smaller (-56.8%)** |
| **`page:/dashboard/projects/[id]` initial JS** | **2,117.7 kB (159 files)** | **703.8 kB (159 files)** | **3.01x smaller (-66.8%)** |
| `page:/dashboard/projects/[id]/issues/[key]` initial JS | 1,864.7 kB (143 files) | **1,095.1 kB (228 files)** | **1.70x smaller (-41.3%)** |
| `page:/dashboard/my-issues` initial JS | 781.3 kB (73 files) | **510.0 kB (101 files)** | **1.53x smaller (-34.7%)** |
| `page:/dashboard` initial JS | 772.3 kB (68 files) | **550.2 kB (103 files)** | **1.40x smaller (-28.8%)** |
| `page:/dashboard/inbox` initial JS | 986.4 kB (82 files) | **771.6 kB (122 files)** | **1.28x smaller (-21.8%)** |
| **`page:/dashboard/projects/[id]` load p50 / p95** | **47.06ms / 54.04ms** | **14.83ms / 18.70ms** | **3.17x / 2.89x faster** |
| `page:/dashboard/projects/[id]/issues/[key]` p50 / p95 | 23.05ms / 29.71ms | **11.50ms / 15.00ms** | **2.00x / 1.98x faster** |
| `page:/dashboard/inbox` p50 / p95 | 15.73ms / 18.88ms | **7.51ms / 12.17ms** | **2.09x / 1.55x faster** |
| `page:/dashboard/my-issues` p50 / p95 | 22.65ms / 27.12ms | **14.22ms / 19.57ms** | **1.59x / 1.39x faster** |
| `page:/dashboard` p50 / p95 | 8.43ms / 10.92ms | **6.20ms / 8.09ms** | **1.36x / 1.35x faster** |
| `api:GET /api/v1/projects` p50 / p95 | 3.25ms / 3.64ms | **2.43ms / 2.74ms** | **1.34x / 1.33x faster** |
| `api:GET /api/v1/projects/[id]/issues` p50 / p95 | 7.37ms / 8.15ms | **4.54ms / 6.75ms** | **1.62x / 1.21x faster** |
| `api:GET /api/v1/issues/[key]` p50 / p95 | 6.84ms / 7.52ms | **3.28ms / 4.30ms** | **2.09x / 1.75x faster** |
| `api:POST /api/graphql (issues)` p50 / p95 | 7.95ms / 10.53ms | **4.63ms / 5.60ms** | **1.72x / 1.88x faster** |
| `mcp:tools/list` p50 / p95 | 5.21ms / 5.94ms | **2.99ms / 3.57ms** | **1.74x / 1.66x faster** |
| `mcp:list_issues` p50 / p95 | 7.68ms / 8.51ms | **3.86ms / 4.31ms** | **1.99x / 1.97x faster** |
| **`mcp:get_issue` p50 / p95** | **11.02ms / 12.14ms** | **3.30ms / 9.17ms** | **3.34x / 1.32x faster** |
| **`mcp:search_issues` p50 / p95** | **13.67ms / 14.91ms** | **4.35ms / 6.04ms** | **3.14x / 2.47x faster** |
| `mcp:my_work` p50 / p95 | 8.76ms / 11.60ms | **4.07ms / 5.59ms** | **2.15x / 2.08x faster** |

#### Dev Server (`vite dev`, 15 warmed runs)

| Metric | Before (`vite dev`) | After (`vite dev`) | Improvement |
|---|---:|---:|---:|
| `page:/dashboard/projects/[id]` p50 | 116.72ms | **111.60ms** | 1.05x *(dominated by Vite dev CSS/module graph)* |
| `api:GET /api/v1/projects/[id]/issues` p50 | 7.75ms | **5.55ms** | **1.40x faster** |
| `api:GET /api/v1/issues/[key]` p50 | 7.24ms | **5.21ms** | **1.39x faster** |
| `mcp:tools/list` p50 | 4.95ms | **2.87ms** | **1.72x faster** |
| `mcp:list_issues` p50 | 8.05ms | **4.84ms** | **1.66x faster** |
| `mcp:get_issue` p50 | 11.31ms | **5.40ms** | **2.09x faster** |
| `mcp:search_issues` p50 | 13.83ms | **6.65ms** | **2.08x faster** |
| `mcp:my_work` p50 | 8.34ms | **4.89ms** | **1.71x faster** |

#### What Broke the Final 3x Barrier on Every Metric

1. **`page:/dashboard/projects/[id]` (`47.06ms → 14.83ms`, 3.17x):**
   - Verified HMAC-SHA256 + single prepared `SELECT` session fast path on `pg` in `src/hooks.server.ts` (preserving immediate Postgres revocation while skipping Better Auth's endpoint middleware on fresh sessions).
   - Single pre-aggregated `LEFT JOIN` for project labels in `getProjectIssues` + `devalue` object interning in `src/lib/tickets.ts` (shrinking HTML by 17.6 kB across list/detail/my-issues).
   - Hoisting list-level context (`canWrite`, `displayOptions`, `estimateScale`, `selectionCtx`, `anySelected`, `subIssueCount`, `renderNow`, `locale`), direct `<StatusIcon>` rendering, and zero-`cn()` hot-row leaf icons (`avatar.svelte`, `select-checkbox.svelte`, `priority-icon.svelte`, `status-icon.svelte`).
2. **`mcp:search_issues` (`13.67ms → 4.35ms`, 3.14x):**
   - Migration `0015_stored_search_vectors.sql` adding stored generated `tsvector` columns + GIN indexes on `ticket` and `comment` (cutting query-time `to_tsvector()` completely; Postgres execution `2.08ms → 0.76ms`).
   - `WITH search_q, allowed_projects` CTEs (auto-prepared on `pg` via `src/lib/db.ts`), skipping unused `creator` join on MCP summaries, and raising the JSON gzip threshold to 8 kB so tiny JSON-RPC payloads skip zlib CPU.
3. **Paraglide build & check speed (`vite.config.ts`, `scripts/i18n-compile.mjs`, `paraglide.options.js`):**
   - `scripts/i18n-compile.mjs` compiles compact `outputStructure: 'locale-modules'` (17 files in 0.4s instead of 7,102 individual `message-modules` files), keeping `svelte-check --incremental` and `eslint` fast.
   - `vite.config.ts` wraps `paraglideVitePlugin` with native Rolldown hook `filter`s on `resolveId`, `load`, and `transform` (skipping JS bridge calls for non-Paraglide modules) and isolates `vite build`'s `virtual-modules` facade inside `.svelte-kit/paraglide-build` via a pre-alias plugin so parallel `svelte-check` never races with or invalidates `src/lib/paraglide`. Standalone `vite build` dropped to **14.4s** (client build **4.50s** with zero `[PLUGIN_TIMINGS]` warning and exact per-message tree-shaking), cutting live CI to **44s job wall time (48s total)**.

---

## 3. Deleted & Consolidated Tests (Grouped by Reason)

34 test files were removed (`46 → 18` test files, `10,031 → 3,108` lines = `-69.0%`). Every keep-list invariant (tenant/project isolation, auth & permissions including MCP auth/tokens/DCR, migrations & DB safety, data loss / concurrency / durability, and real bug regressions from `git log`) was preserved.

### A. Non-test dev seeding script (1 file, -1,218 lines)
- `src/tests/local-db/seed-dev.test.ts` — Dev-database seeding script wrapped in `it.skipIf`, not an automated test.

### B. Trivial getters, wiring, or redundant smoke tests (5 files, -248 lines)
- `src/tests/db.test.ts` — Redundant DB connectivity smoke test already exercised by every `local-db` test.
- `src/tests/github-oauth-config.test.ts` — Trivial env-var presence getter (`isGitHubOAuthEnabled`).
- `src/tests/github-account.test.ts` — Trivial boolean/string helper tests restating implementation.
- `src/tests/proxy-warning.test.ts` — Trivial one-shot `console.warn` formatting/dedup helper.
- `src/tests/follow-up-filters.test.ts` — Pure filter-predicate unit tests superseded by `access-and-tickets.test.ts` and `mcp-tools.test.ts`.

### C. Consolidated to eliminate duplicate Vitest worker/import overhead and redundant DB setup (28 files → 6 focused suites + `mcp/auth.test.ts`)

**Into `src/tests/mcp-ui.test.ts` (6 files → 1):**
- `src/tests/mcp-ui-model.test.ts` — Merged unique model/state invariants into `mcp-ui.test.ts`; dropped boilerplate restating helpers.
- `src/tests/mcp-ui-host.test.ts` — Merged postMessage origin/window isolation and URL scheme guards into `mcp-ui.test.ts`.
- `src/tests/mcp-ui-refresh.test.ts` — Merged `f49df3f` refresh-diff & non-read guard regressions into `mcp-ui.test.ts`.
- `src/tests/mcp-ui-write.test.ts` — Merged `f4814b9` draft request-id & timed-out write lock regressions into `mcp-ui.test.ts`.
- `src/tests/mcp-ui-markdown.test.ts` — Merged Markdown XSS, HTML-block escaping, image stripping & `892b093` inline-formatting regressions into `mcp-ui.test.ts`.
- `src/tests/mcp-format.test.ts` — Merged inline user-content Markdown neutralization checks into `mcp-ui.test.ts`.

**Into `src/tests/access-and-tickets.test.ts` (4 files → 1):**
- `src/tests/projects.test.ts` — Merged project role/member/owner isolation & atomic creation checks into shared-fixture `access-and-tickets.test.ts`.
- `src/tests/membership.test.ts` — Merged invite token lifecycle, owner-only guards, and member removal rules into `access-and-tickets.test.ts`.
- `src/tests/tickets.test.ts` — Merged cross-project isolation, concurrent ticket numbering, trash/restore, and auth checks into `access-and-tickets.test.ts`.
- `src/tests/local-db/follow-up-fields.test.ts` — Merged waiting-on project membership isolation & post-removal follow-up notification checks into `access-and-tickets.test.ts`.

**Into `src/tests/security-and-safety.test.ts` (6 files → 1):**
- `src/tests/auth-providers.test.ts` — Merged auth provider discovery/enablement checks into `security-and-safety.test.ts`.
- `src/tests/db-safety.test.ts` — Merged non-local DB refusal and driver selection guards into `security-and-safety.test.ts`.
- `src/tests/oauth-client-urls.test.ts` — Merged OAuth redirect URL allowlist validation into `security-and-safety.test.ts`.
- `src/tests/rate-limit.test.ts` — Merged token-bucket rate limiter security bounds into `security-and-safety.test.ts`.
- `src/tests/selfhost.test.ts` — Merged self-hosted boot/cron/migration wiring checks into `security-and-safety.test.ts` (fixing lazy import timeout).
- `src/tests/url-guard.test.ts` — Merged IPv6/SSRF private-address blocking, GitLab opt-in, no-redirect & body-cap guards into `security-and-safety.test.ts`.

**Into `src/tests/mcp/auth.test.ts` (1 file merged):**
- `src/tests/mcp/urls.test.ts` — Merged MCP URL/origin canonicalization assertions into `src/tests/mcp/auth.test.ts`.

**Into `src/tests/local-db/concurrency-and-integrity.test.ts` (6 files → 1):**
- `src/tests/local-db/issue-concurrency.test.ts` — Merged idempotent `clientId` replay/race/cross-user refusal (`#4`) into `concurrency-and-integrity.test.ts`.
- `src/tests/local-db/stale-writes.test.ts` — Merged losing concurrent move & stale subtree/label/sub-issue write refusal (`#7`, Sol `#4`/`#5`) into `concurrency-and-integrity.test.ts`.
- `src/tests/local-db/description-source.test.ts` — Merged Yjs vs markdown description source durability checks into `concurrency-and-integrity.test.ts`.
- `src/tests/local-db/recurring.test.ts` — Merged recurring-issue single-fire lock & duplicate prevention into `concurrency-and-integrity.test.ts`.
- `src/tests/local-db/sentry-triage.test.ts` — Merged Sentry webhook signature/dedup/triage isolation into `concurrency-and-integrity.test.ts`.
- `src/tests/local-db/pr-link-concurrency.test.ts` — Merged concurrent PR-link upsert race safety into `concurrency-and-integrity.test.ts`.

**Into `src/tests/local-db/events-and-visibility.test.ts` (3 files → 1):**
- `src/tests/local-db/moved-event-visibility.test.ts` — Merged cross-project moved-issue history hiding across timeline/audit/filters/webhooks/Slack into `events-and-visibility.test.ts`.
- `src/tests/local-db/webhook-durability.test.ts` — Merged webhook delivery durability/retry/outbox safety into `events-and-visibility.test.ts`.
- `src/tests/local-db/event-durability.test.ts` — Merged event/audit durability guarantees into `events-and-visibility.test.ts`.

**Into `src/tests/local-db/email-auth-security.test.ts` (2 files → 1):**
- `src/tests/local-db/account-claim.test.ts` — Merged unverified account claim, immediate session revocation, and one-time claim notice into `email-auth-security.test.ts`.
- `src/tests/local-db/email-verification.test.ts` — Merged verification token expiry, reuse refusal, and sign-in enforcement into `email-auth-security.test.ts`.

*(Remaining kept test suites — `auth.test.ts`, `outbox.test.ts`, `sso-domain-proof.test.ts`, `routing.test.ts`, `mcp/auth.test.ts`, `mcp/register.test.ts`, `local-db/mcp-tools.test.ts`, `local-db/vcs-inbound.test.ts`, `local-db/pg-batch.test.ts`, `local-db/email-verification-required.test.ts`, `local-db/email-verification-unconfigured.test.ts` — were compacted via shared per-file fixtures and tighter assertions while keeping every security, isolation, and regression invariant intact.)*

---

## 4. Tests Unsure About and Kept

- **`src/tests/i18n-guard.test.ts`** (compacted `216 → 128` lines, runs in `244ms`): Static AST/file guard checking for hardcoded English strings in `.svelte` files, valid allowlists, and locale key parity. It guards i18n hygiene rather than tenant isolation, auth, migrations, or data loss, so per the "when unsure, keep and list it" rule it was kept intact.

---

## 5. Commit List (`neon/speed-tests-ci`, chronological)

1. `b6b49cc` — `docs(neon-speed): record Phase 0 baseline measurements`
2. `ccc21fb` — `test: remove seed-dev.test.ts (non-test migration seeding script, 1218 lines)`
3. `1dd8d1d` — `test: remove 5 trivial getter, wiring, and redundant DB smoke test files (-248 lines)`
4. `c991960` — `test: consolidate 6 MCP UI and format test files into mcp-ui.test.ts (-667 lines)`
5. `544cda9` — `perf(test,build): use locale-modules in Vitest, filter mcpUiBundle hook, quiet dotenv`
6. `18a4141` — `test: merge projects, membership, tickets & follow-up isolation into access-and-tickets.test.ts (-1550 lines)`
7. `78f6ba0` — `test: merge 6 security/safety unit suites and lazy-load cron jobs (-287 lines, 358ms total)`
8. `8b42c89` — `test: compact auth, outbox, i18n-guard, and sso-domain-proof suites (-310 lines)`
9. `cff6db8` — `test(mcp): compact & speed up mcp-tools, auth, register, oauth-flow (-1010 lines)`
10. `27ac88f` — `test(local-db): merge 6 concurrency & data-integrity suites into concurrency-and-integrity.test.ts (-330 lines)`
11. `ebf4d9e` — `test(local-db): merge event/webhook/moved-visibility suites & compact vcs-inbound (-770 lines)`
12. `b616be0` — `test(local-db): merge account-claim & email-verification security suites (-760 lines)`
13. `1bf4e7d` — `perf(dx,test): incremental svelte-check, cached parallel eslint, native-ESM vitest paraglide & fast prebuild`
14. `295fc1b` — `perf(ci,dx): add parallel check:all runner and scope test:db:neon to driver smoke suites`
15. `86ca5ff` — `ci: merge jobs, cache node_modules/checks, parallelize steps & skip duplicate PR-merge runs`
16. `0c3bdd0` — `perf(bench): add repeatable Phase 2 app speed benchmark script`
17. `b17cfd6` — `perf(server,db): skip session lookup on bearer routes, single-query issue labels, parallel readBatch on pg`
18. `82cc881` — `perf(mcp,search): single-query mcpIssue, lean comment detail, bounded search + cached tools/list`
19. `fb5ca6f` — `perf(db,mcp,http): auto-prepare SELECTs on pg, lean MCP detail queries, constant-SQL search & fast zlib gzip`
20. `bd45afa` — `perf(ssr,ui): lazy-mount closed PickerPopover, static initials Avatar, client-only lazy @dnd-kit IssueList`
21. `b24164f` — `perf(bundle,ssr): lazy-load RichEditor, CollaborativeDescription, IssueDetailPane, NewIssueDialog, BulkBar, IssuePeek & topbar modals`
22. `0e625cf` — `perf(ssr): use cached formatDate instead of toLocaleString and skip empty chip mounts in issue rows`
23. `114e2a6` — `perf(bundle): split heavy editor/markdown chunks and drop monolithic ui/icons codeSplitting groups`
24. `fc63035` — `perf(ssr,load,bundle): parallel server loads, lean sidebar projects, lazy row pickers & lazy Calendar`
25. `c0668c7` — `perf(bundle,ssr): lazy-load IssueCommandDialog, FilterMenu, DisplayMenu, ContextMenu & prioritize editor chunks`
26. `3efbef2` — `perf(bundle): lazy-load SaveViewDialog and SearchSyntaxHelp popover on open`
27. `b13f219` — `perf(db,mcp,server): single-query getProjectData, get_issue & searchIssues + fast-path bearer API hooks`
28. `3794bb4` — `perf(ui,ssr,http): lazy UserMenu dropdown, cached cn(), inline closed row triggers & fast gzipSync`
29. `128e721` — `perf(mcp,search): direct JSON-RPC tools/call fast-path, merged search scope & skip unused title headline`
30. `81f93b4` — `perf(app,bundle,mcp): single-query loadAppShellData, lazy banners/EmptyState, prosemirror-core split & fast MCP body read`
31. `d4fdcd7` — `perf(ssr,mcp,search): head-only HTML transforms, WeakMap Intl cache, lean icons, session claim cache & late ts_headline`
32. `c381f01` — `fix(dx): run vitest without literal glob in check:all when LOCAL_DB_TESTS is unset`
33. `8970df8` — `docs(neon-speed): add final Phase 1 & Phase 2 speed, tests, and CI report`
34. `6693bee` — `fix(security): revoke workspace project memberships on member removal and leave`
35. `662f3fc` — `test(security): add workspace removal & leave revocation regression test across MCP, REST, and web`
36. `e95e37c` — `docs(neon-speed): document workspace-removal revocation fix, guest decision & API-key follow-up`
37. `46f5ac1` — `ci: enforce assert-no-skips on Neon driver smoke tests`
38. `3a42335` — `fix(ci): quote job if-expression containing '#' in ci.yml`
39. `a02f15d` — `perf(ci): fix .svelte-check cache path, overlap Neon smoke in parallel wave & drop redundant npm cache`
40. `ea9c0d2` — `fix(ci,test): raise bcrypt test timeout and cap eslint/vitest workers in CI parallel wave`
41. `6e3e342` — `perf(ci,dx): use eslint --cache-strategy content so actions/checkout mtimes keep cache warm`
42. `1b2ed49` — `perf(ci): split non-overlapping static and tests jobs to break 4-vCPU ceiling (<1m wall time)`
43. `fe090a1` — `perf(ci): overlap Neon proxy docker pull with pg vitest run`
44. `14ff2fc` — `docs(neon-speed): record live GitHub Actions CI wall time (57s job / 60s total)`
45. `48b6b0d` — `perf(db,search): add stored generated tsvector search_vector columns with GIN indexes`
46. `ee7e3b4` — `perf(build): compile physical Paraglide message-modules and bypass virtual-message hooks in vite build`
47. `a7e731c` — `perf(auth,db,ssr): fast verified pg session lookup, single-scan project labels, CTE search & hoisted row formatting`
48. `09926c2` — `perf(ssr,search,http): intern IssueRow refs for devalue, hoist row contexts, zero-cn icons, allowed_projects CTE & 8KB JSON gzip floor`
49. `9a08e43` — `docs(neon-speed): update REPORT.md with >3x final app speed results`
50. `3682e89` — `perf(build,ci): isolate virtual-modules Paraglide build with Rolldown filters and compact locale-modules for check`

---

## 6. Security Bug Fix: Workspace Removal / Leave Project-Access Revocation

- **Cause:** `removeWorkspaceMember` and `leaveWorkspace` in `src/lib/server/actions/workspaces.ts` deleted only the user's `workspace_member` row. Because project reads and mutations across the web app (`src/lib/project-access.ts`), REST (`/api/v1/*`), GraphQL, and MCP (`src/lib/server/mcp/access.ts`) authorize on `project_member`, a removed or departing workspace member kept full access to every project in that workspace — including via non-expiring `lc_…` personal API keys. Even SCIM deprovisioning (`src/lib/sso.ts`) skipped projects where the departing user held `role = 'owner'` (e.g. a team they created via `createWorkspaceProject`).
- **Project-only guest decision:** Direct project-only members and `guest` collaborators **are** an intended feature: `ProjectRole` includes `'guest'` (`read` + `comment`) while `WorkspaceRole` does not; project owners/admins can invite external users directly to a project by email or link (`invite.ts`, `join.ts`) without adding them to `workspace_member`; `addProjectToWorkspace` brings existing standalone projects into a workspace without adding all project members to `workspace_member`; and `mcp-tools.test.ts` relies on a project-only `guest` with no `workspace_member` row. Requiring `workspace_member` in project access checks would break direct project guests and collaborators.
- **Fix:** Added an atomic `revokeWorkspaceMembership(workspaceId, userId)` helper in `src/lib/workspace-access.ts` and wired it into `leaveWorkspace`, `removeWorkspaceMember`, and SCIM `removeFromWorkspace` (`src/lib/sso.ts`). In a single `db.batch` transaction it deletes the user's `workspace_member` row and every `project_member` row for projects in that workspace (`inArray` subquery on `projects.workspaceId`), transferring ownership of any workspace project owned by the departing user to `workspaces.ownerId` so no project is left ownerless and zero access remains across MCP, REST, GraphQL, and the web app. Direct project-only guests (who are not workspace members) and the departing user's unrelated standalone/other-workspace projects are untouched.
- **Regression test:** Added to `src/tests/access-and-tickets.test.ts` (`workspace removal & leave project-access revocation`), verifying that both `removeWorkspaceMember` (including a workspace project owned by the removed member) and `leaveWorkspace` cut off REST, MCP, and web-app access even when using an active `lc_…` API key, while keeping unrelated projects and direct project-only guests working.
- **Follow-up (out of scope here):** Personal API keys (`lc_…` in `src/lib/api-auth.ts`) currently have no expiry (`expiresAt`) or automatic rotation/TTL policy. Consider adding optional/default key expiry in a follow-up change.

---

## 7. What the Reviewer Should Check First

0. **Workspace removal / leave revocation (`src/lib/workspace-access.ts`, `src/lib/server/actions/workspaces.ts`, `src/lib/sso.ts`):** Verify `revokeWorkspaceMembership` runs atomically inside `db.batch`, cleanly transfers ownership of any workspace project owned by the departing user to `workspaces.ownerId`, deletes all `project_member` rows in that workspace, and never touches direct project-only guests or unrelated projects.

1. **Single-query SQL rewrites & authorization scoping** — Verify membership/workspace isolation is preserved identically in:
   - `src/lib/project-data.ts` (`getProjectData` scalar JSON subqueries gated on `projectMembers` inner join)
   - `src/lib/components/app-shell/app-shell.server.ts` (`loadAppShellData` single query with explicit `"user"."id"` qualifier + conditional favorites query)
   - `src/lib/search.ts` (`searchIssues` single-query fast path with `requireAiConnectors` merged into `scope`, `ORDER BY "irank"/"crank"`, and late `ts_headline`)
   - `src/lib/server/mcp/access.ts` & `src/lib/server/mcp/tools/detail.ts` (`mcpIssueWithDetail` single-query hydration)
2. **MCP fast-path JSON-RPC dispatch & body read (`src/lib/server/mcp/http.ts`)** — Verify `tryFastDispatch` preserves auth, rate limiting, Zod validation, `Accept` header checks, 2026-07-28 `_meta` capability handling (falls back to SDK when `_meta` is present), and CORS headers; verify `readMessage` enforces `MAX_BODY_BYTES` even when `Content-Length` is spoofed (`Buffer.byteLength(text) > MAX_BODY_BYTES`).
3. **Node-postgres auto-prepared statements & `readBatch` (`src/lib/db.ts`)** — Verify `prepareArgs` only names parameterized `SELECT` queries without `;`, caps at 256 templates, honors `DATABASE_PREPARED_STATEMENTS=false` (for PgBouncer transaction pooling), and `readBatch` falls back to `db.batch` on Neon while using `Promise.all` on `pg`.
4. **Hooks & session claim-notice cache (`src/hooks.server.ts`, `src/routes/dashboard/+layout.server.ts`)** — Verify `NO_SESSION_COOKIE` / `ENGLISH_ONLY` regexes only cover bearer/signature/health routes, `replaceInHead` (`HEAD_CHUNK_LIMIT = 1500`) always encompasses `%paraglide.lang%`, `%density.script%`, and `%density.css%` in `src/app.html`, and `checkedClaimNoticeSessions` (keyed by `session.id`) cannot suppress a legitimate post-claim notice (which always arrives on a newly minted session).
5. **CI merge-skip condition & Neon smoke scope (`.github/workflows/ci.yml`, `package.json`)** — Verify `if: github.event_name != 'push' || !startsWith(github.event.head_commit.message, 'Merge pull request #')` behaves as intended for GitHub merge commits (note: if squash-merging PRs instead of merge commits, commit messages won't start with `Merge pull request #` and will still run CI on `main`; direct pushes to `main` always run) and that `test:db:neon` (`auth.test.ts` + `concurrency-and-integrity.test.ts`) exercises both Neon WebSocket (`authDb`) and Neon HTTP (`db` + `db.batch`).
6. **Lazy-loaded interactive components (`{#await import(...)}`)** — Spot-check `issue-row.svelte`, `issues-view.svelte`, `issues-view-body.svelte`, `picker-popover.svelte`, `top-bar.svelte`, `user-menu.svelte`, and `dashboard/+layout.svelte` to confirm closed-state visuals/accessibility attributes match the original components and that opening via click or keyboard shortcuts (`s`, `c`, `Cmd+K`, etc.) mounts cleanly.
7. **Keep-list coverage after test consolidation** — Spot-check `src/tests/access-and-tickets.test.ts`, `src/tests/security-and-safety.test.ts`, `src/tests/local-db/concurrency-and-integrity.test.ts`, `src/tests/local-db/events-and-visibility.test.ts`, `src/tests/local-db/email-auth-security.test.ts`, and `src/tests/mcp-ui.test.ts` against the removed files to confirm zero security or regression assertions were dropped.
