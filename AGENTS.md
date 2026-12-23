# Ticket system

SvelteKit 3, which differs from SvelteKit 2 and most training data. Read the "Verification" section of `docs/migration/SVELTEKIT_REFERENCE.md` before writing code.

## Careful
- Pushing to `main` releases (`npm run deploy`): it checks, builds, then migrates the hosted database. Treat a merge as a production migration: it must still work with the version before it.
- `.env.local` points at the hosted database. Never run `drizzle-kit push`, `migrate` or `studio` against it. Use the local Postgres on :5433 (`postgres://postgres:postgres@localhost:5433/<db>`).
- Keep `@neondatabase/serverless` at `^0.10.4`: 1.0.0 breaks `drizzle-orm/neon-http`.
- The two database drivers in `src/lib/db.ts` are on purpose: Better Auth needs interactive transactions.
- GitHub branches are created with each user's own OAuth token, not a shared one.
- The budget is $0: stay inside the free tiers of Neon, Vercel and GitHub.

## Checks
`npm run check:all` runs everything, database tests included, and is what CI runs. After changing server actions, run `npm run gen:actions`. Only the tests: `npm run test:db [file]`.

## Working
- Run the checks for what you changed once, and the full check once at the end. Do not repeat ones that passed. For money, migrations or login, check as much as you need.
- Do what was asked. List other work worth doing at the end instead of doing it.
- Treat objections from other agents as things to verify, not orders. A real failing case still blocks.
