// The database itself refuses what the app must never write (migration 0016): an unknown role on a membership, and
// a ticket whose state belongs to another project. The app checks both too; this is the backstop for a second writer
// (a script, a new code path, a bad merge).
import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { projectMembers, tickets, workflowStates, workspaceMembers, workspaces } from '@/db/schema';
import { localDb, makeProject, makeUser } from './fixtures';

const uid = () => crypto.randomUUID();

/** The Postgres error code, wherever the driver or drizzle put it (DrizzleQueryError wraps the cause). */
async function pgCode(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (err) {
    const e = err as { code?: string; cause?: { code?: string } };
    return e.cause?.code ?? e.code;
  }
  return undefined;
}

describe.skipIf(!localDb)('tenancy constraints (migration 0016)', () => {
  it('rejects an unknown membership role', async () => {
    const [owner, other] = await Promise.all([makeUser('role-owner'), makeUser('role-other')]);
    const project = await makeProject(owner, 'ROLE');
    const now = new Date();
    expect(
      await pgCode(() =>
        db.insert(projectMembers).values({ id: uid(), projectId: project, userId: other, role: 'superuser' as 'member', createdAt: now }),
      ),
    ).toBe('23514');

    const wsId = uid();
    await db.insert(workspaces).values({ id: wsId, name: 'W', slug: `w-${wsId}`, ownerId: owner, createdAt: now, updatedAt: now });
    expect(
      await pgCode(() =>
        db.insert(workspaceMembers).values({ id: uid(), workspaceId: wsId, userId: other, role: 'root' as 'member', createdAt: now }),
      ),
    ).toBe('23514');
  });

  it('keeps a ticket in a state of its own project, on insert and on a project change', async () => {
    const user = await makeUser('state-owner');
    const [a, b] = await Promise.all([makeProject(user, 'STA'), makeProject(user, 'STB')]);
    const [stateA] = await db.select({ id: workflowStates.id }).from(workflowStates).where(eq(workflowStates.projectId, a)).limit(1);
    const [stateB] = await db.select({ id: workflowStates.id }).from(workflowStates).where(eq(workflowStates.projectId, b)).limit(1);
    const now = new Date();
    const base = { title: 't', sortOrder: 0, createdAt: now, updatedAt: now };

    expect(await pgCode(() => db.insert(tickets).values({ id: uid(), projectId: a, ticketNumber: 1, stateId: stateB.id, ...base }))).toBe('23503');

    const id = uid();
    await db.insert(tickets).values({ id, projectId: a, ticketNumber: 1, stateId: stateA.id, ...base });
    // Moving the ticket without moving its state is refused; moving both in one statement (issue-service move) works.
    expect(await pgCode(() => db.update(tickets).set({ projectId: b }).where(eq(tickets.id, id)))).toBe('23503');
    await db.update(tickets).set({ projectId: b, stateId: stateB.id, ticketNumber: 1 }).where(eq(tickets.id, id));
    expect((await db.select({ p: tickets.projectId }).from(tickets).where(eq(tickets.id, id)))[0].p).toBe(b);
  });
});
