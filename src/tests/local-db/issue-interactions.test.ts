import { afterEach, describe, expect, it, vi } from 'vitest';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { activities, comments, issueLabels, labels, notifications, projects, tickets, workflowStates } from '@/db/schema';
import * as database from '@/lib/db';
import { createIssue, moveIssue, softDelete, updateIssueFields } from '@/lib/issue-service';
import { createCommentAs, deleteCommentAs, loadIssueTimeline, updateCommentAs } from '@/lib/comments';
import { buildTimeline } from '@/lib/timeline';
import { createBranch, saveBranchName } from '@/lib/server/actions/github';
import * as github from '@/lib/github/client';
import { run as runSla } from '@/lib/cron/jobs/sla';
import { searchIssues } from '@/lib/search';
import { groupIssues, patchForNestedMove, manualPlacement } from '@/lib/issue-grouping';
import { setIssueReminder } from '@/lib/server/actions/notifications';
import { deleteWorkflowState } from '@/lib/server/actions/workflow-states';
import { localDb, makeProject, makeUser } from './fixtures';

const { db } = database;
let userId: string;
vi.mock('@/lib/session', async (orig) => ({
  ...(await orig<typeof import('@/lib/session')>()), getSession: async () => ({ user: { id: userId }, session: { id: 'session' } }),
}));
vi.mock('@/lib/kit/request', async (orig) => ({ ...(await orig<typeof import('@/lib/kit/request')>()), after: () => undefined }));

async function fixture() {
  userId = await makeUser('interactions');
  const project = await makeProject(userId, 'INT');
  const actor = { userId };
  const result = await createIssue(actor, project, { title: 'Discuss' });
  if (!result.ok) throw new Error(result.error);
  return { actor, project, issue: result.issue, id: result.issue.id };
}

function beforeWrite(hook: () => Promise<void>) {
  const real = db.batch.bind(db);
  vi.spyOn(db, 'batch').mockImplementationOnce((async (queries: Parameters<typeof db.batch>[0]) => {
    await hook();
    return real(queries);
  }) as unknown as typeof db.batch);
}

describe.skipIf(!localDb)('issue interactions', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([1, 1 + 2 * Number.EPSILON])('persists a drop between tied or adjacent ranks ending at %s', async (rank) => {
    const { actor, project, issue } = await fixture();
    issue.sortOrder = rank === 1 ? 1 : 1 + Number.EPSILON;
    await updateIssueFields(actor, project, issue.id, { sortOrder: issue.sortOrder });
    const end = await createIssue(actor, project, { title: 'End', sortOrder: rank });
    const moving = await createIssue(actor, project, { title: 'Moving' });
    if (!end.ok || !moving.ok) throw new Error('setup');
    const order = async () => (await db.select({ id: tickets.id }).from(tickets)
      .where(eq(tickets.projectId, project)).orderBy(tickets.sortOrder, tickets.ticketNumber)).map((row) => row.id);
    const { sortOrder, shifts } = manualPlacement([issue, moving.issue, end.issue], 1);
    expect((await updateIssueFields(actor, project, moving.issue.id, { sortOrder }, { shifts })).ok).toBe(true);
    expect(await order()).toEqual([issue.id, moving.issue.id, end.issue.id]);
  });

  it('rolls back a drop if a neighbour was reordered concurrently', async () => {
    const { actor, project, issue } = await fixture();
    const end = await createIssue(actor, project, { title: 'End', sortOrder: 1 });
    const moving = await createIssue(actor, project, { title: 'Moving' });
    if (!end.ok || !moving.ok) throw new Error('setup');
    const { sortOrder, shifts } = manualPlacement([issue, moving.issue, end.issue], 1);
    await updateIssueFields(actor, project, end.issue.id, { sortOrder: 7 });
    expect((await updateIssueFields(actor, project, moving.issue.id, { sortOrder }, { shifts })).ok).toBe(false);
    const saved = await db.select({ rank: tickets.sortOrder }).from(tickets)
      .where(eq(tickets.projectId, project)).orderBy(tickets.ticketNumber);
    expect(saved.map((r) => r.rank)).toEqual([1, 7, 3]);
  });

  it('preserves unrelated labels added while a kanban drag was in progress', async () => {
    const { actor, project, issue, id } = await fixture();
    const rows = ['A', 'B', 'C'].map((name) => ({
      id: crypto.randomUUID(), name, description: null, projectId: project, color: '#888888', createdAt: new Date(),
    }));
    await db.insert(labels).values(rows);
    const card = { ...issue, labels: [rows[0]] };
    const [from, to] = groupIssues([card], 'label', { labels: rows, project: { triageEnabled: false }, states: [] });
    await updateIssueFields(actor, project, id, { labelIds: [rows[0].id, rows[2].id] });
    const move = patchForNestedMove(card, [to], [from])!;
    expect((await updateIssueFields(actor, project, id, move)).ok).toBe(true);
    const saved = await db.select().from(issueLabels).where(eq(issueLabels.ticketId, id));
    expect(saved.map((r) => r.labelId).sort()).toEqual([rows[1].id, rows[2].id].sort());
  });

  it('resets time in status when workflow deletion moves an issue to a replacement', async () => {
    const { project, id, issue } = await fixture();
    const replacementId = crypto.randomUUID();
    const old = new Date('2020-01-01');
    await db.insert(workflowStates).values({
      id: replacementId, name: 'Later', type: 'backlog', projectId: project, color: '#777777', position: 1, createdAt: old,
    });
    await db.update(tickets).set({ stateChangedAt: old }).where(eq(tickets.id, id));
    expect(await deleteWorkflowState({ projectId: project, id: issue.stateId, replacementId })).toMatchObject({ ok: true });
    const [row] = await db.select().from(tickets).where(eq(tickets.id, id));
    expect(row.stateChangedAt).toEqual(row.updatedAt);
  });

  it('searches a moved issue by its old key within the current result scope', async () => {
    const { project, actor, issue, id } = await fixture();
    const dest = await makeProject(userId, 'DST');
    expect((await moveIssue(actor, project, id, dest)).ok).toBe(true);
    const key = issue.key.toLowerCase();
    expect(await searchIssues(userId, key, { projectId: project })).toEqual([]);
    expect(await searchIssues(userId, key + ' is:closed')).toEqual([]);
    expect(await searchIssues(userId, key, { projectId: dest })).toMatchObject([{ exactKey: true, issue: { id } }]);
  });

  it('excludes a ticket trashed between exact-key lookup and hydration', async () => {
    const { project, actor, issue, id } = await fixture();
    const read = database.readBatch;
    vi.spyOn(database, 'readBatch').mockImplementationOnce((async (queries: Parameters<typeof read>[0]) => {
      const result = await read(queries);
      await softDelete(actor, project, id);
      return result;
    }) as typeof read);
    expect(await searchIssues(userId, issue.key)).toEqual([]);
  });

  it('does not roll invalid calendar filters into the following month', async () => {
    const { id, project } = await fixture();
    await db.update(tickets).set({ createdAt: new Date('2026-03-02T12:00Z') }).where(eq(tickets.id, id));
    expect(await searchIssues(userId, 'created:2026-02-30', { projectId: project })).toEqual([]);
  });

  it.each(['priority:constructor', 'type:__proto__'])('invalid filter %s cannot crash search', async (query) => {
    const { project } = await fixture();
    expect(await searchIssues(userId, query, { projectId: project })).toEqual([]);
  });

  it('keeps the latest reply and its thread root when a timeline exceeds 500 comments', async () => {
    const { project, id } = await fixture();
    const start = Date.parse('2025-01-01');
    const root = crypto.randomUUID();
    const last = crypto.randomUUID();
    await db.insert(comments).values(Array.from({ length: 502 }, (_, i) => ({
      id: i === 0 ? root : i === 501 ? last : crypto.randomUUID(), ticketId: id, authorId: userId,
      body: String(i), parentId: i === 501 ? root : null, createdAt: new Date(start + i), updatedAt: new Date(start + i),
    })));
    const timeline = await loadIssueTimeline(project, id, userId);
    const items = buildTimeline([], timeline.comments, new Set());
    expect(items.some((i) => i.kind === 'comment' && i.comment.id === root && i.replies.some((r) => r.id === last))).toBe(true);
    expect(timeline.comments.at(-1)?.id).toBe(last);
  });

  it('cannot post into the old project after a move wins the race', async () => {
    const { project, actor, id } = await fixture();
    const dest = await makeProject(userId, 'DST');
    beforeWrite(async () => { expect((await moveIssue(actor, project, id, dest)).ok).toBe(true); });
    expect((await createCommentAs(actor, project, { ticketId: id, body: 'Stale' })).ok).toBe(false);
    expect(await db.select().from(comments).where(eq(comments.ticketId, id))).toHaveLength(0);
  });

  it('rejects a deleted reply target and never records a phantom edit', async () => {
    const { project, actor, id } = await fixture();
    const add = async () => {
      const res = await createCommentAs(actor, project, { ticketId: id, body: 'Root' });
      if (!res.ok) throw new Error(res.error);
      return res.comment.id;
    };
    const commentId = await add();
    beforeWrite(async () => { await deleteCommentAs(actor, project, commentId); });
    expect((await updateCommentAs(actor, project, { commentId, body: 'Gone' })).ok).toBe(false);
    expect(await db.select().from(activities).where(and(eq(activities.ticketId, id), eq(activities.type, 'comment.updated')))).toHaveLength(0);
    const parentId = await add();
    beforeWrite(async () => { await deleteCommentAs(actor, project, parentId); });
    expect(await createCommentAs(actor, project, { ticketId: id, parentId, body: 'Reply' })).toMatchObject({ ok: false });
  });

  it('creates the branch actually saved by the first writer', async () => {
    const { project, id } = await fixture();
    await db.update(projects).set({ githubRepo: 'test/repo' }).where(eq(projects.id, project));
    const createRef = vi.fn();
    const client = {
      rest: {
        users: { getAuthenticated: async () => ({ data: { login: 'alice' } }) },
        repos: { get: async () => ({ data: { default_branch: 'main' } }) },
        git: {
          getRef: async () => {
            await db.update(tickets).set({ githubBranch: 'bob/already-picked' }).where(eq(tickets.id, id));
            return { data: { object: { sha: 'abc' } } };
          },
          createRef,
        },
      },
    };
    vi.spyOn(github, 'userOctokit').mockResolvedValue(client as unknown as Awaited<ReturnType<typeof github.userOctokit>>);
    const result = await createBranch({ projectId: project, ticketId: id });
    expect(createRef).toHaveBeenCalledWith(expect.objectContaining({ ref: 'refs/heads/bob/already-picked' }));
    expect(result).toMatchObject({ ok: true, branch: 'bob/already-picked' });
  });

  it.each(['denied', 'saved', 'moved', 'trashed'])('handles branch creation interrupted by %s', async (kind) => {
    const { project, actor, id } = await fixture();
    await db.update(projects).set({ githubRepo: 'test/repo' }).where(eq(projects.id, project));
    if (kind === 'saved') await db.update(tickets).set({ githubBranch: 'copied/name' }).where(eq(tickets.id, id));
    const client = {
      rest: {
        users: { getAuthenticated: async () => ({ data: { login: 'alice' } }) },
        repos: { get: async () => ({ data: { default_branch: 'main' } }) },
        git: {
          getRef: async () => ({ data: { object: { sha: 'abc' } } }),
          createRef: async () => {
            if (kind === 'moved') {
              const dest = await makeProject(userId, 'DEST');
              expect((await moveIssue(actor, project, id, dest)).ok).toBe(true);
            } else if (kind === 'trashed') {
              expect((await softDelete(actor, project, id)).ok).toBe(true);
            } else {
              throw Object.assign(new Error('Resource not accessible by integration'), { status: 403 });
            }
          },
        },
      },
    };
    vi.spyOn(github, 'userOctokit').mockResolvedValue(client as unknown as Awaited<ReturnType<typeof github.userOctokit>>);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = await createBranch({ projectId: project, ticketId: id });
    expect(result.ok).toBe(false);
    if (!result.ok && (kind === 'moved' || kind === 'trashed')) expect(result.error).toBe('Issue not found.');
    const [row] = await db.select().from(tickets).where(eq(tickets.id, id));
    expect(row.githubBranch).toBe(kind === 'saved' ? 'copied/name' : null);
    expect(row.githubBranchLeaseUntil).toBeNull();
    expect(await db.select().from(activities).where(and(
      eq(activities.ticketId, id), eq(activities.type, 'github.branch_created'),
    ))).toHaveLength(0);
  });

  it('reclaims an expired branch lease and only publishes the name after GitHub accepts it', async () => {
    const { project, id } = await fixture();
    const input = { projectId: project, ticketId: id };
    await db.update(projects).set({ githubRepo: 'test/repo' }).where(eq(projects.id, project));
    await db.update(tickets).set({ githubBranchLeaseUntil: new Date(0) }).where(eq(tickets.id, id));
    const read = async () => (await db.select().from(tickets).where(eq(tickets.id, id)))[0];
    let created = '';
    const client = {
      rest: {
        users: { getAuthenticated: async () => ({ data: { login: 'alice' } }) },
        repos: { get: async () => ({ data: { default_branch: 'main' } }) },
        git: {
          getRef: async () => ({ data: { object: { sha: 'abc' } } }),
          createRef: async ({ ref }: { ref: string }) => {
            created = ref.slice('refs/heads/'.length);
            expect((await read()).githubBranch).toBeNull();
            expect((await saveBranchName({ ...input, name: 'other/branch' })).ok).toBe(false);
            expect((await createBranch(input)).ok).toBe(false);
          },
        },
      },
    };
    vi.spyOn(github, 'userOctokit').mockResolvedValue(client as unknown as Awaited<ReturnType<typeof github.userOctokit>>);
    const result = await createBranch(input);
    expect(created).toBeTruthy();
    expect(result).toMatchObject({ ok: true, branch: created, existed: false });
    expect(await read()).toMatchObject({ githubBranch: created, githubBranchLeaseUntil: null });
    expect(await db.select().from(activities).where(and(
      eq(activities.ticketId, id), eq(activities.type, 'github.branch_created'),
    ))).toHaveLength(1);
  });

  it('retries an SLA notification after its inbox transaction failed', async () => {
    const { id, project } = await fixture();
    const now = new Date('2037-01-01T12:00Z');
    await db.update(tickets).set({ slaDueAt: now, assigneeId: userId }).where(eq(tickets.id, id));
    const outage = vi.spyOn(db, 'batch').mockRejectedValueOnce(new Error('inbox unavailable'));
    try {
      await expect(runSla(now, project)).rejects.toThrow('inbox unavailable');
    } finally { outage.mockRestore(); }
    await runSla(now, project);
    expect(await db.select().from(notifications).where(and(
      eq(notifications.ticketId, id), eq(notifications.type, 'sla_breached'),
    ))).toHaveLength(1);
    expect(await db.select().from(activities).where(and(
      eq(activities.projectId, project), eq(activities.type, 'issue.sla_breached'),
    ))).toHaveLength(1);
  });

  it('keeps just one pending reminder when two tabs replace the same reminder', async () => {
    const { project, id } = await fixture();
    const set = (n: number) => setIssueReminder({
      projectId: project, ticketId: id, remindAt: new Date(Date.now() + n * 3600000).toISOString(),
    });
    await set(1);
    // Keep each replacement open after its INSERT so competing deletes
    // overlap, even on a fast local server.
    const batch = db.batch.bind(db);
    vi.spyOn(db, 'batch').mockImplementation((async (queries: Parameters<typeof db.batch>[0]) =>
      batch([...queries, db.execute(sql`select pg_sleep(0.1)`)])) as typeof db.batch);
    expect((await Promise.all([set(2), set(3), set(4), set(5)])).every((r) => r.ok)).toBe(true);
    const rows = await db.select().from(notifications).where(and(
      eq(notifications.ticketId, id), eq(notifications.type, 'reminder'), isNull(notifications.archivedAt),
    ));
    expect(rows).toHaveLength(1);
  });
});
