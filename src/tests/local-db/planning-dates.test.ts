import { and, eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { activities, cycles, epics, notifications, tickets, users, workflowStates } from '@/db/schema';
import { db } from '@/lib/db';
import { completeCycle, completeEndedCycles, getProjectCycles, insertCycles, rescheduleUpcomingCycles } from '@/lib/cycles';
import { updateCycle } from '@/lib/server/actions/cycles';
import { addEpicRelation, removeEpicRelation } from '@/lib/server/actions/epic-relations';
import {
  createEpic, createMilestone, deleteEpicUpdate, deleteMilestone, postEpicUpdate, updateEpic,
} from '@/lib/server/actions/epics';
import { createEpicLabel, deleteEpicLabel } from '@/lib/server/actions/epic-labels';
import * as issueService from '@/lib/issue-service';
import { createIssue, updateIssueFields } from '@/lib/issue-service';
import { run as runFollowUps } from '@/lib/cron/jobs/follow-ups';
import { localDb, makeProject, makeUser } from './fixtures';

let userId: string;
vi.mock('@/lib/session', async (orig) => ({
  ...(await orig<typeof import('@/lib/session')>()), getSession: async () => ({ user: { id: userId }, session: { id: 'session' } }),
}));
vi.mock('@/lib/kit/request', async (orig) => ({
  ...(await orig<typeof import('@/lib/kit/request')>()), after: () => undefined,
}));
vi.mock('@/lib/notifications/channels', () => ({ deliverToChannels: async () => {} }));

async function project() {
  userId = await makeUser('planner');
  return makeProject(userId, 'PLN');
}

async function epic(projectId: string, name = 'Plan') {
  const result = await createEpic({ projectId, name });
  if (!result.ok || !result.id) throw new Error('epic setup');
  return result.id;
}

const range = (start: string, end: string) => ({ startsAt: new Date(start), endsAt: new Date(end) });

describe.skipIf(!localDb)('cycle scheduling', () => {
  it('respects the reserved dates of an early completion even without cooldown', async () => {
    const projectId = await project();
    const [current] = await insertCycles(projectId, [
      range('2026-06-01', '2026-06-15'), range('2026-06-15', '2026-06-29'),
    ]);
    const now = new Date('2026-06-02T13:00Z');
    await completeCycle({ userId }, projectId, current.id, { completedAt: now, rollover: false });
    await rescheduleUpcomingCycles(projectId, { durationWeeks: 1, weekday: 1, cooldownWeeks: 0 }, now);
    const [, next] = await getProjectCycles(projectId);
    expect(next.startsAt).toEqual(current.endsAt);
  });

  it('does not allow completing a cycle before its UTC start', async () => {
    const projectId = await project();
    const [cycle] = await insertCycles(projectId, [range('2026-06-01', '2026-06-15')]);
    expect(await completeCycle({ userId }, projectId, cycle.id, {
      completedAt: new Date('2026-05-31T23:59:59.999Z'), rollover: false,
    })).toMatchObject({ ok: false });
    expect((await getProjectCycles(projectId))[0].completedAt).toBeNull();
  });

  it('keeps completion retryable when the rollover write fails', async () => {
    const projectId = await project();
    const [current, next] = await insertCycles(projectId, [
      range('2026-03-01', '2026-03-08'), range('2026-03-08', '2026-03-15'),
    ]);
    const issue = await createIssue({ userId }, projectId, { title: 'Move me', cycleId: current.id });
    if (!issue.ok) throw new Error('issue setup');
    const complete = () => completeCycle({ userId }, projectId, current.id, { completedAt: current.endsAt, rollover: true });
    const spy = vi.spyOn(db, 'batch').mockRejectedValueOnce(new Error('rollover interrupted'));
    try {
      await expect(complete()).rejects.toThrow('rollover interrupted');
    } finally {
      spy.mockRestore();
    }
    expect((await getProjectCycles(projectId))[0].completedAt).toBeNull();
    expect(await complete()).toMatchObject({ ok: true, moved: 1, next: { id: next.id } });
  });

  it('does not overwrite a manual move or strand the rest of a rollover batch', async () => {
    const projectId = await project();
    const [current, next] = await insertCycles(projectId, [
      range('2026-03-01', '2026-03-08'), range('2026-03-08', '2026-03-15'),
    ]);
    const issue = await createIssue({ userId }, projectId, { title: 'Moved', cycleId: current.id });
    const other = await createIssue({ userId }, projectId, { title: 'Still open', cycleId: current.id });
    if (!issue.ok || !other.ok) throw new Error('issue setup');
    const planBulkUpdate = issueService.planBulkUpdate;
    const spy = vi.spyOn(issueService, 'planBulkUpdate').mockImplementationOnce(async (...args) => {
      await db.update(tickets).set({ cycleId: null }).where(eq(tickets.id, issue.issue.id));
      return planBulkUpdate(...args);
    });
    try {
      expect(await completeCycle({ userId }, projectId, current.id, {
        completedAt: current.endsAt, rollover: true,
      })).toMatchObject({ ok: true, moved: 1 });
    } finally {
      spy.mockRestore();
    }
    const rows = await db.select().from(tickets).where(eq(tickets.projectId, projectId));
    expect(rows.find((r) => r.id === issue.issue.id)?.cycleId).toBeNull();
    expect(rows.find((r) => r.id === other.issue.id)?.cycleId).toBe(next.id);
  });

  it.each(['move', 'create', 'reopen'])('includes a late %s in rollover before completing the cycle', async (kind) => {
    const projectId = await project();
    const [current, next] = await insertCycles(projectId, [
      range('2026-03-01', '2026-03-08'), range('2026-03-08', '2026-03-15'),
    ]);
    const actor = { userId };
    await createIssue(actor, projectId, { title: 'First', cycleId: current.id });
    const [done] = await db.select().from(workflowStates)
      .where(and(eq(workflowStates.projectId, projectId), eq(workflowStates.type, 'completed')));
    const plan = issueService.planBulkUpdate;
    const late = kind === 'create' ? null : await createIssue(actor, projectId, {
      title: 'Late', ...(kind === 'reopen' ? { stateId: done.id, cycleId: current.id } : {}),
    });
    const spy = vi.spyOn(issueService, 'planBulkUpdate').mockImplementationOnce(async (...args) => {
      const result = await plan(...args);
      if (late?.ok) {
        const [open] = await db.select().from(workflowStates)
          .where(and(eq(workflowStates.projectId, projectId), eq(workflowStates.type, 'unstarted')));
        expect((await updateIssueFields(actor, projectId, late.issue.id,
          kind === 'move' ? { cycleId: current.id } : { stateId: open.id })).ok).toBe(true);
      } else {
        expect((await createIssue(actor, projectId, { title: 'Late', cycleId: current.id })).ok).toBe(true);
      }
      return result;
    });
    try {
      expect(await completeCycle(actor, projectId, current.id, {
        completedAt: current.endsAt, rollover: true,
      })).toMatchObject({ ok: true, moved: 2 });
    } finally {
      spy.mockRestore();
    }
    expect(await db.select({ cycle: tickets.cycleId }).from(tickets).where(eq(tickets.projectId, projectId)))
      .toEqual([{ cycle: next.id }, { cycle: next.id }]);
  });

  it('does not auto-complete a cycle extended after the cron scan', async () => {
    const projectId = await project();
    const [current, next] = await insertCycles(projectId, [
      range('2026-03-01', '2026-03-08'), range('2026-03-08', '2026-03-15'),
    ]);
    await createIssue({ userId }, projectId, { title: 'Roll', cycleId: current.id });
    const planBulkUpdate = issueService.planBulkUpdate;
    const spy = vi.spyOn(issueService, 'planBulkUpdate').mockImplementationOnce(async (...args) => {
      await db.update(cycles).set({ endsAt: new Date('2026-03-22') }).where(eq(cycles.id, next.id));
      return planBulkUpdate(...args);
    });
    try {
      await completeEndedCycles({ userId }, projectId, new Date('2026-03-16'), { rollover: true });
    } finally {
      spy.mockRestore();
    }
    expect((await getProjectCycles(projectId))[1].completedAt).toBeNull();
  });

  it('only commits one of two edits into the same free date range', async () => {
    const projectId = await project();
    const rows = await insertCycles(projectId, [
      range('2026-03-01', '2026-03-05'), range('2026-03-15', '2026-03-20'),
    ]);
    // Warm both pool connections so neither request waits on connection setup.
    await Promise.all([getProjectCycles(projectId), getProjectCycles(projectId)]);
    const results = await Promise.all(rows.map(({ id }) => updateCycle({
      projectId, cycleId: id, startDate: '2026-03-08', endDate: '2026-03-08',
    })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const [first, second] = await getProjectCycles(projectId);
    expect(first.endsAt.getTime()).toBeLessThanOrEqual(second.startsAt.getTime());
  });
});

describe.skipIf(!localDb)('epic changes', () => {
  it('does not invert dates when independent edits race', async () => {
    const projectId = await project();
    const id = await epic(projectId);
    const results = await Promise.all([
      updateEpic({ projectId, id, patch: { startDate: '2028-03-01' } }),
      updateEpic({ projectId, id, patch: { targetDate: '2028-02-29' } }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const [row] = await db.select().from(epics).where(eq(epics.id, id));
    expect(row.startDate && row.targetDate).toBeNull();
  });

  it('prevents a dependency loop and duplicate removal events during races', async () => {
    const projectId = await project();
    const [a, b, c] = await Promise.all(['A', 'B', 'C'].map((name) => epic(projectId, name)));
    const link = (epicId: string, otherEpicId: string) =>
      addEpicRelation({ projectId, epicId, otherEpicId, kind: 'blocks' });
    const first = await link(a, b);
    if (!first.ok || !first.id) throw new Error('relation setup');
    const results = await Promise.all([link(b, c), link(c, a)]);
    expect.soft(results.filter((r) => r.ok)).toHaveLength(1);
    const remove = () => removeEpicRelation({ projectId, id: first.id! });
    expect.soft((await Promise.all([remove(), remove()])).filter((r) => r.ok)).toHaveLength(1);
    const events = await db.select().from(activities).where(eq(activities.projectId, projectId));
    expect(events.filter((e) => e.type === 'epic.relation_removed')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'epic.relation_added')).toHaveLength(2);
  });

  it('keeps health in sync with the newest update when writes arrive out of order', async () => {
    const projectId = await project();
    const epicId = await epic(projectId);
    const health = async () => (await db.select().from(epics).where(eq(epics.id, epicId)))[0].health;
    const newest = await postEpicUpdate({ projectId, epicId, body: 'Ready', health: 'on_track' });
    if (!newest.ok || !newest.id) throw new Error('update setup');
    try {
      vi.setSystemTime(new Date('2020-01-01T00:00Z'));
      await postEpicUpdate({ projectId, epicId, body: 'Delayed', health: 'at_risk' });
    } finally {
      vi.useRealTimers();
    }
    expect(await health()).toBe('on_track');
    await deleteEpicUpdate({ projectId, id: newest.id });
    expect(await health()).toBe('at_risk');
  });

  it('records only one activity for concurrent deletion of the same epic label', async () => {
    const projectId = await project();
    const result = await createEpicLabel({ projectId, name: 'Phase', color: '#008800' });
    if (!result.ok || !result.label) throw new Error('label setup');
    const remove = () => deleteEpicLabel({ projectId, id: result.label!.id });
    expect((await Promise.all([remove(), remove()])).filter((r) => r.ok)).toHaveLength(1);
    expect(await db.select().from(activities).where(and(
      eq(activities.projectId, projectId), eq(activities.type, 'epic_label.deleted'),
    ))).toHaveLength(1);
  });

  it('does not reset manual health when another request has already removed the update', async () => {
    const projectId = await project();
    const epicId = await epic(projectId);
    await postEpicUpdate({ projectId, epicId, body: 'First', health: 'on_track' });
    const post = await postEpicUpdate({ projectId, epicId, body: 'Next', health: 'at_risk' });
    if (!post.ok || !post.id) throw new Error('update setup');
    const input = { projectId, id: post.id };
    const batch = db.batch.bind(db);
    const spy = vi.spyOn(db, 'batch').mockImplementationOnce((async (queries) => {
      await deleteEpicUpdate(input);
      await updateEpic({ projectId, id: epicId, patch: { health: 'off_track' } });
      return batch(queries);
    }) as typeof db.batch);
    try {
      expect(await deleteEpicUpdate(input)).toMatchObject({ ok: false });
    } finally {
      spy.mockRestore();
    }
    expect((await db.select().from(epics).where(eq(epics.id, epicId)))[0].health).toBe('off_track');
  });

  it('only deletes an update once and keeps the last health if the feed is emptied', async () => {
    const projectId = await project();
    const epicId = await epic(projectId);
    const post = await postEpicUpdate({ projectId, epicId, body: 'Ready', health: 'on_track' });
    if (!post.ok || !post.id) throw new Error('update setup');
    const remove = () => deleteEpicUpdate({ projectId, id: post.id! });
    expect((await Promise.all([remove(), remove()])).filter((r) => r.ok)).toHaveLength(1);
    expect((await db.select().from(epics).where(eq(epics.id, epicId)))[0].health).toBe('on_track');
  });

  it('deletes a milestone once and preserves the epic on linked issues', async () => {
    const projectId = await project();
    const epicId = await epic(projectId);
    const milestone = await createMilestone({ projectId, epicId, name: 'Release' });
    if (!milestone.ok || !milestone.id) throw new Error('milestone setup');
    const issue = await createIssue({ userId }, projectId, { title: 'Ship', milestoneId: milestone.id });
    if (!issue.ok) throw new Error('issue setup');
    const remove = () => deleteMilestone({ projectId, id: milestone.id! });
    expect((await Promise.all([remove(), remove()])).filter((r) => r.ok)).toHaveLength(1);
    expect((await db.select().from(tickets).where(eq(tickets.id, issue.issue.id)))[0])
      .toMatchObject({ epicId, milestoneId: null });
  });
});

describe.skipIf(!localDb)('waiting on and follow-up reminders', () => {
  it('can retry a failed inbox insert without losing the reminder', async () => {
    const projectId = await project();
    const created = await createIssue({ userId }, projectId, {
      title: 'Retry', assigneeId: userId, followUp: '2101-01-02',
    });
    if (!created.ok) throw new Error('issue setup');
    const id = created.issue.id;
    const now = new Date(2101, 0, 2);
    const spy = vi.spyOn(db, 'batch').mockRejectedValueOnce(new Error('inbox unavailable'));
    try {
      await expect(runFollowUps(now, projectId)).rejects.toThrow('inbox unavailable');
    } finally {
      spy.mockRestore();
    }
    await runFollowUps(now, projectId);
    expect(await db.select().from(notifications).where(eq(notifications.ticketId, id))).toHaveLength(1);
  });

  it('skips an issue trashed between candidate selection and inbox delivery', async () => {
    const projectId = await project();
    const created = await createIssue({ userId }, projectId, {
      title: 'Canceled', assigneeId: userId, followUp: '2102-01-02',
    });
    if (!created.ok) throw new Error('issue setup');
    const id = created.issue.id;
    const now = new Date(2102, 0, 2);
    const batch = db.batch.bind(db);
    const spy = vi.spyOn(db, 'batch').mockImplementationOnce((async (queries) => {
      await db.update(tickets).set({ deletedAt: now }).where(eq(tickets.id, id));
      return batch(queries);
    }) as typeof db.batch);
    try {
      await runFollowUps(now, projectId);
    } finally {
      spy.mockRestore();
    }
    expect(await db.select().from(notifications).where(eq(notifications.ticketId, id))).toHaveLength(0);
    expect((await db.select().from(tickets).where(eq(tickets.id, id)))[0].followUpNotifiedOn).toBeNull();
  });

  it('handles a deleted waiting-on user, local midnight, retries and a revised date', async () => {
    const waitingOnId = await makeUser('waiting');
    userId = await makeUser('owner');
    const projectId = await makeProject(userId, 'FUP', [waitingOnId]);
    const created = await createIssue({ userId }, projectId, {
      title: 'Reply', assigneeId: userId, waitingOnId, followUp: '2028-02-29',
    });
    if (!created.ok) throw new Error('issue setup');
    const id = created.issue.id;
    await db.delete(users).where(eq(users.id, waitingOnId));
    const notes = () => db.select().from(notifications).where(and(
      eq(notifications.ticketId, id), eq(notifications.type, 'follow_up'),
    ));
    await runFollowUps(new Date(2028, 1, 28, 23, 59, 59), projectId);
    expect(await notes()).toHaveLength(0);
    const midnight = new Date(2028, 1, 29);
    await Promise.all([runFollowUps(midnight, projectId), runFollowUps(midnight, projectId)]);
    expect(await notes()).toMatchObject([{ userId, data: { summary: 'follow-up date reached' } }]);
    await updateIssueFields({ userId }, projectId, id, { followUp: '2028-03-01' });
    await runFollowUps(midnight, projectId);
    expect(await notes()).toHaveLength(1);
    await runFollowUps(new Date(2028, 2, 2), projectId);
    expect(await notes()).toHaveLength(2);
  });
});
