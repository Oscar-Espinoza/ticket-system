// Live-safety lint for migrations (they run on Vercel production builds:
// vercel.json). A CHECK or FOREIGN KEY added to a table that already exists
// must be NOT VALID, so the deploy reads no existing row and cannot fail on one;
// validate it afterwards with a guarded VALIDATE CONSTRAINT (see 0016).
// Migrations up to FIRST_CHECKED are grandfathered. Usage: node scripts/check-migrations.mjs [file...]
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const FIRST_CHECKED = 16;
const dir = new URL('../src/db/migrations/', import.meta.url).pathname;
const files = process.argv.length > 2 ? process.argv.slice(2) : readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => join(dir, f));

const problems = [];
for (const file of files.filter((f) => f.endsWith('.sql'))) {
  const number = Number(basename(file).slice(0, 4));
  if (!(number >= FIRST_CHECKED)) continue;
  const sql = readFileSync(file, 'utf8').replace(/--[^\n]*/g, '');
  const created = new Set([...sql.matchAll(/create table\s+(?:if not exists\s+)?(?:"?\w+"?\.)?"?(\w+)"?/gi)].map((m) => m[1]));
  for (const statement of sql.split(/;\s*/)) {
    const m = /alter table\s+(?:only\s+)?(?:"?\w+"?\.)?"?(\w+)"?\s+add constraint\s+"?(\w+)"?\s+(check|foreign key)/i.exec(statement);
    if (!m || created.has(m[1]) || /not valid/i.test(statement)) continue;
    problems.push(`${basename(file)}: ${m[3].toUpperCase()} ${m[2]} on existing table ${m[1]} must be NOT VALID`);
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('migrations: constraints on existing tables are NOT VALID');
