// Consolidated DB concurrency, idempotency, stale-write, description-source,
// recurring-schedule, Sentry triage, and PR-link concurrency regressions.
import { describe, expect, it, vi } from 'vitest';
import { and, eq, inArray, sql } from 'drizzle-orm';

vi.mock('@/lib/kit/request', async (orig) => ({ ...(await orig<typeof import('@/lib/kit/request')>()), after: () => undefined }));

import { db } from '@/lib/db';
import { activities, attachments, githubPullRequests, issueLabels, labels, projects, recurringIssues, tickets } from '@/db/schema';
import { reconcileTarget } from '@/lib/components/collab/reconcile';
import * as issues from '@/lib/issue-service';
import { createFromSchedule, occurrenceIssueId, runDueRecurringIssues } from '@/lib/recurring';
import { handleSentryWebhook } from '@/lib/sentry/webhook';
import { syncPullRequest, type VcsPullRequest } from '@/lib/vcs/automation';
import { localDb, makeProject, makeUser } from './fixtures';

const uid = () => crypto.randomUUID();

/** Intercepts the 2nd db.batch() call inside an operation to simulate a concurrent write. */
function onSecondBatch(hook: () => Promise<void>) {
  const realBatch = db.batch.bind(db);
  let calls = 0;
  const spy = vi.spyOn(db, 'batch').mockImplementation((async (q: Parameters<typeof db.batch>[0]) => {
    if (++calls === 2) { spy.mockRestore(); await hook(); }
    return realBatch(q);
  }) as unknown as typeof db.batch);
  return () => spy.mockRestore();
}

describe.skipIf(!localDb)('issue concurrency, stale writes & description source', () => {
  it('idempotent createIssue clientId handles replays, races, and cross-user refusal (#4)', async () => {
    const [a, b] = await Promise.all([makeUser('idm-a'), makeUser('idm-b')]);
    const project = await makeProject(a, 'IDM', [b]);
    const clientId = uid(), raceId = uid();

    const first = await issues.createIssue({ userId: a }, project, { title: 'Once' }, { id: clientId });
    const again = await issues.createIssue({ userId: a }, project, { title: 'Once' }, { id: clientId });
    expect(first.ok && again.ok && again.issue.id === first.issue.id && again.issue.number === first.issue.number).toBe(true);
    expect((await issues.createIssue({ userId: b }, project, { title: 'Steal' }, { id: clientId })).ok).toBe(false);
    expect((await issues.createIssue({ userId: a }, project, { title: 'Bad' }, { id: 'not-a-uuid' })).ok).toBe(false);

    const racing = await Promise.all([
      issues.createIssue({ userId: a }, project, { title: 'Race' }, { id: raceId }),
      issues.createIssue({ userId: a }, project, { title: 'Race' }, { id: raceId }),
    ]);
    expect(racing.every((r) => r.ok && r.issue.id === raceId)).toBe(true);
    expect((await db.select({ id: tickets.id }).from(tickets).where(eq(tickets.projectId, project))).length).toBe(2);
    expect((await db.select({ c: projects.ticketCounter }).from(projects).where(eq(projects.id, project)))[0].c).toBe(2);
  });

  it('refuses losing concurrent moves and stale subtree/label/sub-issue writes (#7, Sol #4/#5)', async () => {
    const user = await makeUser('mover');
    const [src, toB, toC] = await Promise.all([makeProject(user, 'SRC'), makeProject(user, 'TOB'), makeProject(user, 'TOC')]);
    const now = new Date();
    const [lblA, lblB, lblC, lblAOnly] = [uid(), uid(), uid(), uid()];
    await db.insert(labels).values([
      { id: lblA, projectId: src, name: 'bug', color: '#f00', createdAt: now },
      { id: lblB, projectId: toB, name: 'bug', color: '#f00', createdAt: now },
      { id: lblC, projectId: toC, name: 'bug', color: '#f00', createdAt: now },
      { id: lblAOnly, projectId: src, name: 'a-only', color: '#000', createdAt: now },
    ]);

    // Two concurrent moves: loser writes nothing.
    const c1 = await issues.createIssue({ userId: user }, src, { title: 'Contested', labelIds: [lblA] });
    if (!c1.ok) throw new Error('setup');
    const moveRes = await Promise.all([issues.moveIssue({ userId: user }, src, c1.issue.id, toB), issues.moveIssue({ userId: user }, src, c1.issue.id, toC)]);
    expect(moveRes.filter((r) => r.ok)).toHaveLength(1);
    const [{ projectId: winner }] = await db.select({ projectId: tickets.projectId }).from(tickets).where(eq(tickets.id, c1.issue.id));
    const loser = winner === toB ? toC : toB;
    expect((await db.select({ labelId: issueLabels.labelId }).from(issueLabels).where(eq(issueLabels.ticketId, c1.issue.id))).map((l) => l.labelId)).toEqual([winner === toB ? lblB : lblC]);
    expect(await db.select({ id: activities.id }).from(activities).where(and(eq(activities.ticketId, c1.issue.id), eq(activities.projectId, loser)))).toEqual([]);
    expect((await db.select({ c: projects.ticketCounter }).from(projects).where(eq(projects.id, loser)))[0].c).toBe(0);

    // Move whose subtree changed mid-flight is refused; retry succeeds.
    const [parent, child] = [await issues.createIssue({ userId: user }, src, { title: 'P' }), await issues.createIssue({ userId: user }, src, { title: 'C' })];
    if (!parent.ok || !child.ok) throw new Error('setup');
    let restore = onSecondBatch(async () => { await db.update(tickets).set({ parentId: parent.issue.id }).where(eq(tickets.id, child.issue.id)); });
    try { expect((await issues.moveIssue({ userId: user }, src, parent.issue.id, toB)).ok).toBe(false); } finally { restore(); }
    expect((await db.select({ projectId: tickets.projectId }).from(tickets).where(inArray(tickets.id, [parent.issue.id, child.issue.id]))).every((r) => r.projectId === src)).toBe(true);
    expect(await issues.moveIssue({ userId: user }, src, parent.issue.id, toB)).toMatchObject({ ok: true, moved: 2 });

    // Stale label update & sub-issue create after concurrent move both fail cleanly.
    const staleLbl = await issues.createIssue({ userId: user }, src, { title: 'StaleLbl', labelIds: [lblA] });
    if (!staleLbl.ok) throw new Error('setup');
    restore = onSecondBatch(async () => { expect((await issues.moveIssue({ userId: user }, src, staleLbl.issue.id, toB)).ok).toBe(true); });
    try { expect((await issues.updateIssueFields({ userId: user }, src, staleLbl.issue.id, { labelIds: [lblAOnly] })).ok).toBe(false); } finally { restore(); }
    expect((await db.select({ labelId: issueLabels.labelId }).from(issueLabels).where(eq(issueLabels.ticketId, staleLbl.issue.id))).map((l) => l.labelId)).toEqual([lblB]);

    const movingParent = await issues.createIssue({ userId: user }, src, { title: 'MovingP' });
    if (!movingParent.ok) throw new Error('setup');
    restore = onSecondBatch(async () => { expect((await issues.moveIssue({ userId: user }, src, movingParent.issue.id, toB)).ok).toBe(true); });
    try { expect((await issues.createIssue({ userId: user }, src, { title: 'Orphan', parentId: movingParent.issue.id })).ok).toBe(false); } finally { restore(); }
    expect(await db.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.projectId, src), eq(tickets.parentId, movingParent.issue.id)))).toEqual([]);
  });

  it('tracks collab vs external description source and compare-and-set adoption (#6)', async () => {
    expect(reconcileTarget({ markdown: 's', source: 'collab', rev: 3 }, 'stale', 'markdown')).toEqual({ stored: 's', winner: 'collab' });
    expect(reconcileTarget({ markdown: 'api', source: 'external', rev: 4 }, 'stale', 'markdown')).toEqual({ stored: 'api', winner: 'markdown' });
    expect(reconcileTarget({ markdown: 'api', source: 'external', rev: 4 }, 'x', 'markdown', 4).winner).toBe('collab');
    expect(reconcileTarget({ markdown: 'api', source: 'external', rev: 5 }, 'x', 'markdown', 4).winner).toBe('markdown');

    const user = await makeUser('desc'), project = await makeProject(user, 'DSC');
    const created = await issues.createIssue({ userId: user }, project, { title: 'Doc' });
    if (!created.ok) throw new Error('setup');
    const id = created.issue.id;
    const row = async () => (await db.select({ s: tickets.descriptionSource, r: tickets.descriptionRev }).from(tickets).where(eq(tickets.id, id)))[0];

    await issues.updateIssueFields({ userId: user }, project, id, { description: 'from doc' }, { descriptionSource: 'collab' });
    expect(await row()).toEqual({ s: 'collab', r: 0 });
    await issues.updateIssueFields({ userId: user }, project, id, { description: 'from API' });
    expect(await row()).toEqual({ s: 'external', r: 1 });
    await issues.updateIssueFields({ userId: user }, project, id, { title: 'Renamed' });
    expect((await row()).s).toBe('external');
    expect(await issues.markDescriptionProjected(project, id, 'from doc')).toBe(false);
    expect(await issues.markDescriptionProjected(uid(), id, 'from API')).toBe(false);
    expect(await issues.markDescriptionProjected(project, id, '  from API \n')).toBe(true);
    expect((await row()).s).toBe('collab');
  });
});

describe.skipIf(!localDb)('recurring, Sentry triage & PR link concurrency', () => {
  it('handles interrupted, failed, and overlapping recurring runs without duplicates (#8)', async () => {
    const user = await makeUser('rec');
    const [p1, p2, p3] = await Promise.all([makeProject(user, 'RC1'), makeProject(user, 'RC2'), makeProject(user, 'RC3')]);
    const due = new Date('2026-10-01T00:00:00Z'), now = new Date('2026-10-05T09:00:00Z');
    const mkSched = async (projectId: string, title: string) => {
      const id = uid();
      await db.insert(recurringIssues).values({ id, projectId, createdById: user, title, schedule: { freq: 'daily', interval: 1, start: '2026-10-01' }, nextRunAt: due, createdAt: due, updatedAt: due });
      return (await db.select().from(recurringIssues).where(eq(recurringIssues.id, id)))[0];
    };
    const count = async (p: string) => (await db.select({ id: tickets.id }).from(tickets).where(eq(tickets.projectId, p))).length;

    const r1 = await mkSched(p1, 'Weekly');
    expect((await createFromSchedule(r1, now, occurrenceIssueId(r1.id, r1.nextRunAt))).ok).toBe(true);
    expect(await runDueRecurringIssues(now, p1)).toEqual({ created: 1, failed: 0 });
    expect(await count(p1)).toBe(1);
    expect((await db.select().from(recurringIssues).where(eq(recurringIssues.id, r1.id)))[0].nextRunAt.getTime()).toBeGreaterThan(now.getTime());

    const r2 = await mkSched(p2, '');
    expect(await runDueRecurringIssues(now, p2)).toEqual({ created: 0, failed: 1 });
    expect((await db.select().from(recurringIssues).where(eq(recurringIssues.id, r2.id)))[0].nextRunAt.getTime()).toBe(due.getTime());

    await mkSched(p3, 'Standup');
    const overlap = await Promise.all([runDueRecurringIssues(now, p3), runDueRecurringIssues(now, p3), runDueRecurringIssues(now, p3)]);
    expect(overlap.reduce((n, r) => n + r.created, 0)).toBe(1);
    expect(await count(p3)).toBe(1);
  });

  it('commits Sentry triage atomically, deduplicates races, and re-opens after trash (27c5adf, 2ca9d6e)', async () => {
    const user = await makeUser('sentry');
    const projectId = await makeProject(user, 'SNT');
    const [project] = await db.select({ id: projects.id, ticketKey: projects.ticketKey }).from(projects).where(eq(projects.id, projectId));
    const alert = (id: string) => ({ action: 'triggered', data: { triggered_rule: 'Errors', event: { issue_id: id, web_url: `https://acme.sentry.io/organizations/acme/issues/${id}/events/abc/`, title: `Err ${id}`, culprit: 'a.js', level: 'error' } } });
    const counts = async () => ({
      issues: (await db.select({ id: tickets.id }).from(tickets).where(eq(tickets.projectId, projectId))).length,
      links: (await db.select({ id: attachments.id }).from(attachments).innerJoin(tickets, eq(tickets.id, attachments.ticketId)).where(eq(tickets.projectId, projectId))).length,
    });

    const sid = String(Date.now());
    const guard = `refuse_sentry_${sid}`;
    await db.execute(sql.raw(`create function ${guard}() returns trigger language plpgsql as $$ begin raise exception 'link refused'; end $$`));
    await db.execute(sql.raw(`create trigger ${guard} before insert on attachment for each row when (new.url = 'https://acme.sentry.io/organizations/acme/issues/${sid}/') execute function ${guard}()`));
    try {
      await expect(handleSentryWebhook(project, 'event_alert', alert(sid), null)).rejects.toThrow();
      expect(await counts()).toEqual({ issues: 0, links: 0 });
    } finally {
      await db.execute(sql.raw(`drop trigger ${guard} on attachment`));
      await db.execute(sql.raw(`drop function ${guard}()`));
    }
    await Promise.all([handleSentryWebhook(project, 'event_alert', alert(sid), null), handleSentryWebhook(project, 'event_alert', alert(sid), null)]);
    expect(await counts()).toEqual({ issues: 1, links: 1 });

    await db.update(tickets).set({ deletedAt: new Date() }).where(eq(tickets.projectId, projectId));
    await Promise.all([handleSentryWebhook(project, 'event_alert', alert(sid), null), handleSentryWebhook(project, 'event_alert', alert(sid), null)]);
    expect(await counts()).toEqual({ issues: 2, links: 2 });
  });

  it('deduplicates concurrent PR link/merge deliveries and matches repo case-insensitively (41eb9cb)', async () => {
    const user = await makeUser('prl'), projectId = await makeProject(user, 'PRL');
    const [row] = await db.select({ id: projects.id, ticketKey: projects.ticketKey }).from(projects).where(eq(projects.id, projectId));
    const proj = { ...row, prOpenStateId: null, prMergeStateId: null };
    const created = await Promise.all([0, 1].map((i) => issues.createIssue({ userId: user }, projectId, { title: `I${i}` })));
    const list = created.map((r) => { if (!r.ok) throw new Error('setup'); return r.issue; });
    const pr = (key: string, number: number, extra: Partial<VcsPullRequest> = {}): VcsPullRequest => ({
      provider: 'github', repo: 'acme/app', number, title: `Fix ${key}`, body: null,
      url: `https://github.com/acme/app/pull/${number}`, state: 'open', draft: false, branch: null, author: 'octocat', mergedAt: null, updatedAt: null, ...extra,
    });
    const evCount = async (ids: string[], type: string) => {
      const rows = await db.select({ ticketId: activities.ticketId }).from(activities).where(and(inArray(activities.ticketId, ids), eq(activities.type, type)));
      return ids.map((id) => rows.filter((r) => r.ticketId === id).length);
    };

    await Promise.all(list.flatMap((iss, i) => [syncPullRequest(proj, pr(iss.key, 100 + i), 'opened'), syncPullRequest(proj, pr(iss.key, 100 + i), 'updated')]));
    const ids = list.map((i) => i.id);
    expect(await evCount(ids, 'github.pr_linked')).toEqual([1, 1]);
    expect((await db.select({ id: githubPullRequests.id }).from(githubPullRequests).where(inArray(githubPullRequests.ticketId, ids))).length).toBe(2);

    await Promise.all(list.flatMap((iss, i) => {
      const merged = pr(iss.key, 100 + i, { state: 'merged', mergedAt: new Date() });
      return [syncPullRequest(proj, merged, 'closed'), syncPullRequest(proj, merged, 'updated')];
    }));
    expect(await evCount(ids, 'github.pr_merged')).toEqual([1, 1]);

    // Case-insensitive repo match updates existing link without second pr_linked.
    const c3 = await issues.createIssue({ userId: user }, projectId, { title: 'Case' });
    if (!c3.ok) throw new Error('setup');
    await syncPullRequest(proj, pr(c3.issue.key, 300, { repo: 'Acme/App' }), 'opened');
    await syncPullRequest(proj, pr(c3.issue.key, 300, { repo: 'acme/app', title: `Fix ${c3.issue.key} (renamed)` }), 'updated');
    const links = await db.select().from(githubPullRequests).where(eq(githubPullRequests.ticketId, c3.issue.id));
    expect(links).toHaveLength(1);
    expect(links[0].title).toBe(`Fix ${c3.issue.key} (renamed)`);
    expect(await evCount([c3.issue.id], 'github.pr_linked')).toEqual([1]);
  });
});
