// When two callers already loaded the same row, only the one that deletes
// it should emit the removal event. Keep the lock, event and delete in the
// same transaction on both drivers.
import { eq, exists } from 'drizzle-orm';
import { epicLabels, epicRelations } from '@/db/schema';
import { db } from '@/lib/db';
import { insertEventIf, publishIssueEvents, toStored, type IssueEventInput } from '@/lib/events';

export async function deleteWithEpicEvent(
  table: typeof epicLabels | typeof epicRelations,
  id: string,
  event: IssueEventInput,
): Promise<boolean> {
  const [stored] = toStored([event]);
  const match = eq(table.id, id);
  const [, , deleted] = await db.batch([
    db.select({ id: table.id }).from(table).where(match).for('update'),
    insertEventIf(stored, exists(db.select({ id: table.id }).from(table).where(match))),
    db.delete(table).where(match).returning({ id: table.id }),
  ]);
  if (!deleted.length) return false;
  publishIssueEvents([stored]);
  return true;
}
