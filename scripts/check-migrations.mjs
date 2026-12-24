// Live-safety lint for migrations (they run on Vercel production builds:
// vercel.json). A CHECK or FOREIGN KEY added to a table that already exists
// must be NOT VALID, so the deploy reads no existing row and cannot fail on one;
// validate it afterwards with a guarded VALIDATE CONSTRAINT (see 0016).
// The version that is live keeps running on the migrated database until the new
// one replaces it, and comes back if we roll back. So a migration only adds:
// drop, rename, retype or require a column in the release AFTER the last code
// that used it, and say so in the file: `-- previous version ok: <why>`.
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
  const raw = readFileSync(file, 'utf8');
  // Without comments and the contents of texts, so neither can hide or fake a statement.
  const sql = raw.replace(/'(?:[^']|'')*'|--[^\n]*/g, (found) => (found[0] === "'" ? "''" : ''));
  const reason = /^-- previous version ok: \S/m.test(raw);
  const breaks = (text) => reason || problems.push(`${basename(file)}: the live version may break on "${text.trim().split('\n')[0].slice(0, 80)}"`);
  const created = new Set([...sql.matchAll(/create table\s+(?:if not exists\s+)?(?:"?\w+"?\.)?"?(\w+)"?/gi)].map((m) => m[1]));
  for (const statement of sql.split(/;\s*/)) {
    if (/^\s*drop table/i.test(statement)) breaks(statement);
    const [, table, changes] = /alter table\s+(?:if exists\s+)?(?:only\s+)?(?:"?\w+"?\.)?"?(\w+)"?\s+(.*)/is.exec(statement) ?? [];
    if (!table || created.has(table)) continue;
    // One statement can hold several changes: split at the commas outside parentheses.
    for (const change of changes.split(/,(?![^(]*\))/).map((text) => text.trim())) {
      const column = /^add\s+(?!constraint\b|check\b|foreign\b|primary\b|unique\b|exclude\b)(?:column\s+)?(?:if not exists\s+)?(?:"[^"]+"|\w+)(.*)/is.exec(change)?.[1];
      if (/^drop (?!constraint)|^rename|^alter\b.*\b(?:drop default|set not null|type)\b/is.test(change)) breaks(change);
      else if (column && /\bnot null\b/i.test(column) && !/\b(?:default|generated)\b/i.test(column)) breaks(change);
      if (/^add\s+(?:constraint\s+\S+\s+)?(?:check|foreign key)/i.test(change) ? !/not valid/i.test(change) : /\b(?:references|check)\b/i.test(column ?? '')) {
        problems.push(`${basename(file)}: a CHECK or FOREIGN KEY on existing table ${table} must be added as a NOT VALID constraint: "${change.slice(0, 80)}"`);
      }
    }
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('migrations: the live version keeps working on them');
