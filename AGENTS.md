# AGENTS.md

Linear-style ticket system for small teams (kanban, GitHub branch/PR status sync, MCP). SvelteKit 3 + Svelte 5 runes +
TypeScript, Drizzle on Postgres (Neon hosted, or self-hosted `pg`), Better Auth, Tailwind 4 + bits-ui. Deploys to Vercel.

## This is NOT the SvelteKit you know
SvelteKit 3 breaks from SvelteKit 2 and most training data: config lives in `vite.config.ts` (no `svelte.config.js`),
`$lib` is `#lib` (this repo uses the `@/` alias), `$app/stores` is gone (`$app/state`), `invalidateAll` is `refreshAll`,
remote functions are experimental, `redirect()` is not allowed in commands. Read `docs/migration/SVELTEKIT_REFERENCE.md`
(its "Verification" section wins) and `docs/migration/PLAN.md` (repo conventions) before writing code.

## Run and verify
- `npm run dev:local` (local Postgres on :5433, see below) or `npm run dev`; `npm run check` (svelte-check), `npm run lint`.
- `npm run check:all`: type-check, lint, tests and build in parallel (what CI runs). `.claude/fast-check <files>` is the
  per-file version. Targeted tests: `npx vitest run <file>`; DB tests: `npm run test:db` (needs the local Postgres).
- Local Postgres (:5433): `docker run -d --rm --name ts-pg -p 5433:5432 --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=main postgres:17-alpine`, then `DATABASE_URL=postgres://postgres:postgres@localhost:5433/main node scripts/migrate.mjs`.
- After changing server actions: `npm run gen:actions` (generated remote-function wrappers).
- Migrations: `npm run check:migrations` (drift); `npm run db:migrate` applies them.

## Deploy
Pushing to `main` deploys on Vercel (other branches don't), and the production build runs `npm run db:migrate` against
the hosted database. Treat a merge to `main` as a production migration. Cron `/api/cron/daily`.

## Hard rules
- **Never run `drizzle-kit push`/`migrate`/`studio` against the hosted database.** `drizzle.config.ts` refuses a
  `DATABASE_URL` that isn't on this machine unless `DRIZZLE_ALLOW_REMOTE=1` is in the shell (an env file can't set it).
  `.env.local` holds the hosted URL. Use `DATABASE_URL=postgres://postgres:postgres@localhost:5433/<db>`.
- Pin `@neondatabase/serverless@^0.10.4`: v1.0.0 breaks `drizzle-orm/neon-http`.
- Two drivers by design (`src/lib/db.ts`): `neon-http` for app queries, `neon-serverless` (WebSocket) for Better Auth,
  which needs interactive transactions. Any non-Neon `DATABASE_URL` uses node-postgres with a `db.batch` shim that keeps
  neon-http's one-transaction contract; self-hosted containers run with `SELF_HOSTED=true` (migrates and runs daily jobs
  on start, `src/hooks.server.ts`).
- GitHub branch creation uses each user's own OAuth token, not a shared PAT.
- Budget is $0: stay inside the free tiers of Neon, Vercel and GitHub.

## Docs
`docs/migration/` (SvelteKit reference, PLAN), `docs/untangle/decision-log.md` (shared owners of rules and constants),
`docs/API.md`, `docs/MCP.md`, `docs/SELF_HOSTING.md`, `.planning/STATE.md` (current state).
