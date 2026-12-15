// Run before inserting the inbox rows in the same db.batch. A competing
// claim or an edit after selection invalidates the entire plan (22012);
// the job then re-reads eligibility and recipients. Even when every
// recipient opted out, the claim still needs to commit.
import { sql, type SQL } from 'drizzle-orm';
import { tickets } from '@/db/schema';
import { db } from '@/lib/db';
import { ticketVersion } from '@/lib/tickets';

export function claimTickets(rows: { id: string; version: string }[], set: SQL, pending?: SQL) {
  const expected = sql.join(rows.map(({ id, version }) => sql`(${id}, ${version})`), sql`, `);
  return db.execute(sql`
    with claimed as (
      update ${tickets} set ${set}
      from (values ${expected}) as candidate(id, version)
      where ${tickets.id} = candidate.id and ${ticketVersion} = candidate.version
        and ${pending ?? sql`true`}
      returning ${tickets.id}
    )
    select 1 / case when count(*) = ${rows.length} then 1 else 0 end from claimed
  `);
}
