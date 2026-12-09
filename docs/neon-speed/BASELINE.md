# Baseline Measurements (Phase 0)

Captured on branch `neon/speed-tests-ci` at commit `1ea246a` (`Merge pull request #22 from Oscar-Espinoza/feat/instant-language-switch`), before any changes.

Repository visibility (`gh repo view --json isPrivate`): **public** (`Oscar-Espinoza/ticket-system`).

---

## 1. CI History

Data from `gh run list --limit 15` and `gh run view <id> --json jobs` / `gh api .../jobs/<jobId>/logs`.

### Recent Runs

| Run ID | Event | Branch | Conclusion | Wall Time | `ci` Job | `neon-driver` Job | Title |
|---|---|---|---|---:|---:|---:|---|
| 43810993579 | `push` | `main` | success | 278s (4m38s) | 158s | 275s | Merge PR #22 (`feat/instant-language-switch`) |
| 43810123991 | `pull_request` | `feat/instant-language-switch` | success | 381s (6m21s) | 196s | 377s | feat(i18n): language switches at once |
| 43809189926 | `pull_request` | `feat/instant-language-switch` | success | 289s (4m49s) | — | — | feat(i18n): language switches at once |
| 43804182190 | `push` | `main` | success | 291s (4m51s) | 168s | 288s | Merge PR #21 (`feat/smooth-language-switch`) |
| 43803422176 | `pull_request` | `feat/smooth-language-switch` | success | 356s (5m56s) | — | — | feat(i18n): switch language in place |
| 43802111501 | `pull_request` | `feat/smooth-language-switch` | success | 379s (6m19s) | — | — | feat(i18n): switch language in place |
| 43792433332 | `push` | `main` | success | 459s (7m39s) | 191s | 457s | Merge PR #20 (`fix/mcp-ui-bundle-i18n`) |
| 43791772064 | `pull_request` | `fix/mcp-ui-bundle-i18n` | success | 278s (4m38s) | — | — | fix(ci): keep i18n out of MCP cards bundle |
| 43785327601 | `push` | `main` | success | 365s (6m05s) | 96s | 362s | Merge PR #18 (`feat/i18n-scaffolding`) |
| 43785310705 | `pull_request` | `feat/i18n-scaffolding` | success | 448s (7m28s) | — | — | feat(i18n): Paraglide scaffolding |

**Observations:**
- Every merged PR runs CI **twice** (once on `pull_request`, then immediately again on `push` to `main`), totaling **10–14 minutes** of wall time per merged change across 4 runner jobs.
- Single CI runs take **278s–459s (4m38s–7m39s)**, with median ~356s (~6m).
- The `neon-driver` job dominates wall time (**275s–457s**), re-running the entire `local-db` + `mcp` test suite through `local-neon-http-proxy` — `mcp-tools.test.ts` alone takes **218s** on Neon vs **2.7s** on `pg` (80x slower due to per-query HTTP proxy overhead).
- Both `ci` and `neon-driver` independently start Postgres containers, checkout, setup Node, run `npm ci`, and migrate the DB.

### Step Breakdown of Latest Successful Runs

#### Run `43810993579` (`push` to `main`, 278s total)

**Job `ci` (158s):**
| Step | Duration |
|---|---:|
| Set up job + Initialize containers (postgres:17-alpine) | 13s |
| Guard + checkout + setup-node + `npm ci` | 25s |
| `npm run check` | 23s |
| `npm run lint` | 17s |
| `npm run build` | 20s |
| Migrate the service database | 1s |
| Unit tests (`vitest run src/tests/*.test.ts`) | 21s |
| Local-database tests (`npm run test:db`) | 32s |
| Schema and migrations agree (`drizzle-kit generate`) | 1s |

**Job `neon-driver` (275s):**
| Step | Duration |
|---|---:|
| Set up job + Initialize containers (postgres:17-alpine) | 12s |
| Guard + checkout + setup-node + `npm ci` | 21s |
| Migrate the service database | 0s |
| Start the local Neon proxy (`docker run`) | 11s |
| Database tests through the Neon driver (`test:db:neon`) | 228s |

#### Run `43810123991` (`pull_request`, 381s total)
- `ci`: 196s (`check` 32s, `lint` 23s, `build` 33s, unit tests 29s, local-db tests 47s).
- `neon-driver`: 377s (`test:db:neon` 330s).

---

## 2. Local Timings

Measured sequentially on this machine (no overlapping runs) against a throwaway local `postgres:17-alpine` container on `localhost:5433/main` (migrated via `node scripts/migrate.mjs`) with the same env vars as CI (`DATABASE_DRIVER=pg`, dummy auth vars).

| Command | Real Time | Notes |
|---|---:|---|
| `pnpm check` (`svelte-kit sync && i18n-compile && svelte-check`) | **35.10s** | 0 errors, 7 warnings |
| `pnpm lint` (`eslint`) | **20.31s** | 0 errors, 171 warnings |
| `pnpm build` (`prebuild: build:mcp-ui` + `vite build`) | **21.25s** | `mcp-ui-bundle` plugin accounts for 73% of SSR & 59% of client plugin time |
| `vitest run src/tests/*.test.ts` (25 files, 218 tests) | **13.32s** | 2 files (`selfhost.test.ts`, `url-guard.test.ts`) timed out at 5000ms due to lazy heavy imports (`@/lib/cron`, `@/lib/vcs/gitlab`) inside `it()` blocks under worker contention (transform 81.55s, import 108.95s) |
| `npm run test:db` (21 files, 165 passed, 1 skipped) | **17.35s** | Vitest duration 16.05s: transform 75.23s, **import 181.00s**, tests 24.25s |
| **Full local check (sum of all 5)** | **107.33s** | **89.98s** excluding `test:db` |

**Key bottlenecks discovered locally:**
1. **Vitest module import overhead**: Across 46 test files, default isolated worker processes spend ~290 CPU-seconds re-importing Drizzle, Better Auth, SvelteKit, and app modules while actual test execution is a fraction of total time.
2. **Lazy heavy imports inside `it()` blocks**: `selfhost.test.ts` (`await import('@/lib/cron')`) and `url-guard.test.ts` (`await import('@/lib/vcs/gitlab')`) pull in the entire server graph inside a 5s test timeout, causing flaky timeouts locally and 2–3s overhead in CI.
3. **`mcp-ui-bundle` Vite plugin**: `resolveId` runs a regex + `existsSync` on every module resolution during SSR and client builds (59–73% of plugin time).
4. **`svelte-check` & `eslint` uncached / serial**: Neither uses incremental/cache flags or ESLint multi-core concurrency.

---

## 3. Slowest Test Files (Top 10)

### Local (`pg` driver)

| Rank | File | Tests | Local Time | CI (`pg`) Time | CI (`neon`) Time |
|---|---|---:|---:|---:|---:|
| 1 | `src/tests/url-guard.test.ts` | 53 | 10,274ms* | 2,161ms | — |
| 2 | `src/tests/selfhost.test.ts` | 8 | 10,036ms* | 2,858ms | — |
| 3 | `src/tests/local-db/account-claim.test.ts` | 9 | 3,969ms | 2,257ms | 57,128ms |
| 4 | `src/tests/local-db/mcp-tools.test.ts` | 30 | 3,855ms | 2,749ms | 218,006ms |
| 5 | `src/tests/local-db/email-verification.test.ts` | 13 | 3,042ms | 1,642ms | 18,143ms |
| 6 | `src/tests/local-db/email-verification-required.test.ts` | 2 | 1,787ms | 1,043ms | 7,561ms |
| 7 | `src/tests/local-db/vcs-inbound.test.ts` | 5 | 1,671ms | 695ms | 71,265ms |
| 8 | `src/tests/local-db/moved-event-visibility.test.ts` | 2 | 1,311ms | 415ms | 28,312ms |
| 9 | `src/tests/db-safety.test.ts` | 9 | 1,148ms | 975ms | — |
| 10 | `src/tests/local-db/pr-link-concurrency.test.ts` | 3 | 1,084ms | 590ms | 24,246ms |

*\*Timed out at 5s per affected test due to heavy dynamic `import()` inside `it()` blocks.*

### CI Top 10 Slowest (Run `43810993579`, `pg` vs `neon-driver`)

On `pg` (`ci` job):
1. `src/tests/membership.test.ts` — **6,193ms** (14 tests)
2. `src/tests/projects.test.ts` — **6,030ms** (9 tests)
3. `src/tests/selfhost.test.ts` — **2,858ms** (8 tests)
4. `src/tests/local-db/mcp-tools.test.ts` — **2,749ms** (30 tests)
5. `src/tests/local-db/account-claim.test.ts` — **2,257ms** (9 tests)
6. `src/tests/url-guard.test.ts` — **2,161ms** (53 tests)
7. `src/tests/local-db/email-verification.test.ts` — **1,642ms** (13 tests)
8. `src/tests/local-db/email-verification-required.test.ts` — **1,043ms** (2 tests)
9. `src/tests/db-safety.test.ts` — **975ms** (9 tests)
10. `src/tests/tickets.test.ts` — **827ms** (17 tests)

On `neon-driver` (`test:db:neon`):
1. `src/tests/local-db/mcp-tools.test.ts` — **218,006ms** (3m38s)
2. `src/tests/local-db/vcs-inbound.test.ts` — **71,265ms**
3. `src/tests/local-db/account-claim.test.ts` — **57,128ms**
4. `src/tests/local-db/follow-up-fields.test.ts` — **33,457ms**
5. `src/tests/local-db/moved-event-visibility.test.ts` — **28,312ms**
6. `src/tests/local-db/pr-link-concurrency.test.ts` — **24,246ms**
7. `src/tests/local-db/webhook-durability.test.ts` — **23,386ms**
8. `src/tests/local-db/email-verification.test.ts` — **18,143ms**
9. `src/tests/local-db/event-durability.test.ts` — **16,480ms**
10. `src/tests/local-db/sentry-triage.test.ts` — **14,971ms**

---

## 4. Test Suite Size

| Category | Files | Lines |
|---|---:|---:|
| Test files (`src/tests/**/*.test.ts`) | 46 | 9,509 |
| Test helpers (`setup.ts`, `fixtures.ts`, `guard.ts`, `auth-email-flow.ts`, `oauth-flow.ts`) | 5 | 522 |
| **Total TypeScript test code (`src/tests/**/*.ts`)** | **51** | **10,031** |
| i18n allowlists (`src/tests/i18n-allowlist/*.json`) | 6 | 30 |
| **Total in `src/tests/`** | **57** | **10,061** |

### Largest Test Files

| File | Lines |
|---|---:|
| `src/tests/local-db/seed-dev.test.ts` | 1,218 |
| `src/tests/local-db/mcp-tools.test.ts` | 961 |
| `src/tests/membership.test.ts` | 705 |
| `src/tests/local-db/account-claim.test.ts` | 519 |
| `src/tests/projects.test.ts` | 447 |
| `src/tests/local-db/vcs-inbound.test.ts` | 429 |
| `src/tests/tickets.test.ts` | 371 |
| `src/tests/local-db/email-verification.test.ts` | 324 |
| `src/tests/local-db/follow-up-fields.test.ts` | 278 |
| `src/tests/local-db/moved-event-visibility.test.ts` | 276 |
| `src/tests/local-db/webhook-durability.test.ts` | 273 |
| `src/tests/mcp-ui-model.test.ts` | 258 |
| `src/tests/mcp/register.test.ts` | 255 |
| `src/tests/local-db/event-durability.test.ts` | 217 |
| `src/tests/i18n-guard.test.ts` | 216 |

---

## 5. Targets

| Metric | Baseline | Floor (Initial) | Stretch Goal (Updated) |
|---|---:|---:|---:|
| CI run duration | 278s–459s (median 356s) | < 150s (2.5m) | **< 60s (1m)** |
| CI runs per merged change | 2 (`pull_request` + `push`) | ≤ 1 | **≤ 1** |
| Test code size (`src/tests/**/*.ts`) | 10,031 lines (51 files) | ≤ 7,021 (-30%) | **≤ 4,012 (-60%)** |
| Full local check (`check`+`lint`+`vitest`+`build`) | 107.33s (incl. `test:db`) / 89.98s (excl.) | faster | **5x faster (< 21.5s incl. / < 18s excl.)** |
| App worst 3 measurements (Phase 2) | TBD in Phase 2 | ≥ 30% better | **≥ 3x better** |
