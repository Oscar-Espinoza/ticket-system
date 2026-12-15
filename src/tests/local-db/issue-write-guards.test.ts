import { afterEach, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { activities, collabDocs, collabUpdates, projects, tickets, workflowStates } from '@/db/schema';
import { db } from '@/lib/db';
import { awarenessKey, issueCollabKey } from '@/lib/collab/codec';
import * as issues from '@/lib/issue-service';
import { getTicketById } from '@/lib/tickets';
import { runProjectAutomations } from '@/lib/automation';
import { localDb, makeProject, makeUser } from './fixtures';

vi.mock('@/lib/kit/request', async (orig) => ({ ...(await orig<typeof import('@/lib/kit/request')>()), after: () => undefined }));

// Commit a real competing transaction after the operation has planned its write.
function beforeBatch(n: number, hook: () => Promise<void>) {
  const real = db.batch.bind(db);
  const spy = vi.spyOn(db, 'batch').mockImplementation((async (queries: Parameters<typeof db.batch>[0]) => {
    if (--n === 0) {
      spy.mockRestore();
      await hook();
    }
    return real(queries);
  }) as unknown as typeof db.batch);
}

async function fixture() {
  const actor = { userId: await makeUser('writer') };
  const project = await makeProject(actor.userId, 'SRC');
  const result = await issues.createIssue(actor, project, { title: 'Original' });
  if (!result.ok) throw new Error(result.error);
  const { id, stateId } = result.issue;
  return { actor, project, id, stateId, read: () => getTicketById(project, id) };
}

describe.skipIf(!localDb)('issue write guards', () => {
  afterEach(() => vi.restoreAllMocks());

  it('refuses a stale trash dialog after restore and a restore racing the delete itself', async () => {
    const { actor, project, id, read } = await fixture();
    const restore = async () => {
      expect((await issues.restore(actor, project, id)).ok).toBe(true);
    };
    await issues.softDelete(actor, project, id);
    await restore();
    expect((await issues.purge(actor, project, id)).ok).toBe(false);
    await issues.softDelete(actor, project, id);
    beforeBatch(1, restore);
    expect((await issues.purge(actor, project, id)).ok).toBe(false);
    expect(await read()).toMatchObject({ deletedAt: null });
    expect(await db.select().from(activities).where(and(
      eq(activities.projectId, project), eq(activities.type, 'issue.purged'),
    ))).toHaveLength(0);
  });

  it('keeps collaborative state for restore, drops snapshots, updates and awareness on purge', async () => {
    const { actor, project, id } = await fixture();
    const key = issueCollabKey(id);
    const keys = [key, awarenessKey(key)];
    await db.insert(collabDocs).values({ key, stateBase64: 'AAA=', updatedAt: new Date() });
    await db.insert(collabUpdates).values(keys.map((key) => ({ key, updateBase64: 'AAA=', createdAt: new Date() })));
    await issues.softDelete(actor, project, id);
    const snapshots = () => db.select().from(collabDocs).where(eq(collabDocs.key, key));
    expect(await snapshots()).toHaveLength(1);
    expect((await issues.purge(actor, project, id)).ok).toBe(true);
    expect(await snapshots()).toHaveLength(0);
    expect(await db.select().from(collabUpdates).where(inArray(collabUpdates.key, keys))).toHaveLength(0);
  });

  it('does not purge a fresh trash entry after the daily job selected an expired one', async () => {
    const { actor, project, id, read } = await fixture();
    await db.update(tickets).set({ deletedAt: new Date('2020-01-01') }).where(eq(tickets.id, id));
    beforeBatch(1, async () => {
      await issues.restore(actor, project, id);
      await issues.softDelete(actor, project, id);
    });
    await runProjectAutomations(project);
    expect((await read())?.deletedAt).toBeInstanceOf(Date);
  });

  it('does not auto-close a recently edited issue selected before the edit', async () => {
    const { actor, project, id, read } = await fixture();
    await db.update(projects).set({ autoCloseMonths: 1 }).where(eq(projects.id, project));
    await db.update(tickets).set({ updatedAt: new Date('2020-01-01') }).where(eq(tickets.id, id));
    beforeBatch(1, async () => {
      await issues.updateIssueFields(actor, project, id, { title: 'Now active' });
    });
    await runProjectAutomations(project);
    expect(await read()).toMatchObject({ title: 'Now active', state: { type: 'backlog' } });
  });

  it('does not commit a stale state transition or a stale bulk edit on a trashed row', async () => {
    const { actor, project, id, read } = await fixture();
    const states = await db.select().from(workflowStates).where(eq(workflowStates.projectId, project));
    const done = states.find((s) => s.type === 'completed')!;
    const active = states.find((s) => s.type === 'started')!;
    beforeBatch(2, async () => {
      await issues.updateIssueFields(actor, project, id, { stateId: active.id });
    });
    expect((await issues.updateIssueFields(actor, project, id, { stateId: done.id })).ok).toBe(false);
    expect(await read()).toMatchObject({ stateId: active.id, completedAt: null });
    const second = await issues.createIssue(actor, project, { title: 'Second' });
    if (!second.ok) throw new Error(second.error);
    beforeBatch(2, async () => { await issues.softDelete(actor, project, id); });
    expect((await issues.bulkUpdate(actor, project, [id, second.issue.id], { priority: 'high' })).ok).toBe(false);
    expect((await read())?.priority).toBe('none');
    expect((await getTicketById(project, second.issue.id))?.priority).toBe('none');
  });

  it('does not overwrite a new state during a move to another project', async () => {
    const { actor, project, id, read } = await fixture();
    const dest = await makeProject(actor.userId, 'DST');
    const [done] = await db.select().from(workflowStates).where(and(
      eq(workflowStates.projectId, project), eq(workflowStates.type, 'completed'),
    ));
    beforeBatch(2, async () => { await issues.updateIssueFields(actor, project, id, { stateId: done.id }); });
    expect((await issues.moveIssue(actor, project, id, dest)).ok).toBe(false);
    expect((await read())?.stateId).toBe(done.id);
    expect(await issues.moveIssue(actor, project, id, dest)).toMatchObject({ ok: true, issue: { state: { type: 'completed' } } });
  });

  it('rejects reciprocal parenting when the other link commits after the ancestor read', async () => {
    const { actor, project, id, read } = await fixture();
    const other = await issues.createIssue(actor, project, { title: 'Other' });
    if (!other.ok) throw new Error(other.error);
    beforeBatch(2, async () => {
      expect((await issues.updateIssueFields(actor, project, other.issue.id, { parentId: id })).ok).toBe(true);
    });
    expect((await issues.updateIssueFields(actor, project, id, { parentId: other.issue.id })).ok).toBe(false);
    expect((await read())?.parentId).toBeNull();
  });

  it('checks ancestors and moves descendants beyond 50 levels without stranding a child', async () => {
    const { actor, project, id, stateId } = await fixture();
    const dest = await makeProject(actor.userId, 'DST');
    const ids = [id, ...Array.from({ length: 51 }, () => crypto.randomUUID())];
    const now = new Date();
    await db.insert(tickets).values(ids.slice(1).map((child, i) => ({
      id: child, projectId: project, stateId, title: 'Nested', ticketNumber: i + 2,
      parentId: ids[i], createdAt: now, updatedAt: now,
    })));
    await db.update(projects).set({ ticketCounter: ids.length }).where(eq(projects.id, project));
    expect((await issues.updateIssueFields(actor, project, id, { parentId: ids.at(-1) })).ok).toBe(false);
    expect(await issues.moveIssue(actor, project, id, dest)).toMatchObject({ ok: true, moved: ids.length });
    expect(await getTicketById(dest, ids.at(-1)!)).toMatchObject({ parentId: ids.at(-2) });
  });
});
