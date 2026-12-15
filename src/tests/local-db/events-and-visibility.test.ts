// Consolidated event durability, webhook/Slack durability, and moved-issue
// cross-project visibility / redaction tests (gap D #1, review #4/#5/#9).
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray, like, sql } from 'drizzle-orm';

vi.mock('@/lib/kit/request', async (orig) => ({ ...(await orig<typeof import('@/lib/kit/request')>()), after: () => undefined }));
vi.mock('@/lib/events', async (orig) => ({ ...(await orig<typeof import('@/lib/events')>()), publishIssueEvents: () => undefined }));

import { db } from '@/lib/db';
import { activities, githubPullRequests, labels, projectMembers, projects, tickets, webhookDeliveries, webhooks, workflowStates } from '@/db/schema';
import { resolveAuditScope } from '@/lib/audit';
import { createCommentAs, loadIssueTimeline, updateCommentAs } from '@/lib/comments';
import { loadAuditLogView } from '@/lib/components/audit/audit-log-view.server';
import { run as runSlaJob } from '@/lib/cron/jobs/sla';
import { commitWithEvents, type StoredIssueEvent } from '@/lib/events';
import { SLACK_URL_PREFIX } from '@/lib/integrations/event-types';
import { deliverWebhooks, sweepPendingEvents, type WebhookPayload } from '@/lib/integrations/outgoing-webhooks';
import { postToSlack } from '@/lib/integrations/slack';
import * as issues from '@/lib/issue-service';
import { recordedIn } from '@/lib/moved-events';
import { applyPolicyToOpenIssues } from '@/lib/sla-server';
import { syncClosingCommits, syncPullRequest } from '@/lib/vcs/automation';
import { GET as exportAudit } from '../../routes/api/audit/+server';
import { localDb, makeProject, makeUser } from './fixtures';

const uid = () => crypto.randomUUID();
const later = () => new Date(Date.now() + 10 * 60_000);
const eventsOf = (ticketId: string, type: string) => db.select().from(activities).where(and(eq(activities.ticketId, ticketId), eq(activities.type, type)));

let server: Server;
let hookUrl = '';
const received: { event: string; delivery: string; body: string }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      received.push({ event: String(req.headers['x-webhook-event']), delivery: String(req.headers['x-webhook-delivery']), body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  hookUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function captureSlack(work: () => Promise<void>) {
  const posts: string[] = [];
  const realFetch = globalThis.fetch, proxyHost = process.env.NEON_PROXY_HOST;
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const u = String(input instanceof Request ? input.url : input);
    if (!u.startsWith(SLACK_URL_PREFIX)) {
      if (proxyHost && new URL(u).host === proxyHost) return realFetch(input, init);
      throw new Error(`unexpected fetch: ${u}`);
    }
    posts.push(String(init?.body));
    return new Response(null, { status: 200 });
  });
  try { await work(); } finally { spy.mockRestore(); }
  return posts;
}

async function auditExport(viewerId: string, projectId: string, extra = '') {
  const res = await exportAudit({ url: new URL(`http://localhost/api/audit?scope=project&id=${projectId}&format=json${extra}`), locals: { user: { id: viewerId } } } as never);
  expect(res.status).toBe(200);
  return res.text();
}

describe.skipIf(!localDb)('moved-issue visibility & cross-project isolation', () => {
  it('hides destination and cross-project history from non-members across timeline, audit, filters, webhooks & Slack', async () => {
    const [owner, aOnly, bOnly, both] = await Promise.all([makeUser('mv-o'), makeUser('mv-a'), makeUser('mv-b'), makeUser('mv-both')]);
    const [a, b] = await Promise.all([makeProject(owner, 'MVA', [aOnly, both]), makeProject(owner, 'MVB', [bOnly, both])]);
    await db.update(projectMembers).set({ role: 'admin' }).where(inArray(projectMembers.userId, [aOnly, bOnly, both]));
    const [[aRow], [bRow]] = await Promise.all([
      db.select({ key: projects.ticketKey }).from(projects).where(eq(projects.id, a)),
      db.select({ key: projects.ticketKey }).from(projects).where(eq(projects.id, b)),
    ]);

    const secretState = `Quarantine-${uid().slice(0, 8)}`, secretLabel = `embargoed-${uid().slice(0, 8)}`, secretTitle = `Codename-${uid().slice(0, 8)}`;
    const [[st], [lbl]] = await Promise.all([
      db.insert(workflowStates).values({ id: uid(), projectId: b, name: secretState, type: 'started', color: '#888', position: 9, createdAt: new Date() }).returning({ id: workflowStates.id }),
      db.insert(labels).values({ id: uid(), projectId: b, name: secretLabel, color: '#888', createdAt: new Date() }).returning({ id: labels.id }),
    ]);
    await db.insert(webhooks).values([a, b].map((projectId) => ({ id: uid(), projectId, url: hookUrl, secret: 'shh', events: [], createdAt: new Date() })));
    await db.update(projects).set({ slackWebhookUrl: `${SLACK_URL_PREFIX}services/T0/B0/x`, slackEvents: null }).where(eq(projects.id, a));

    // A → B (secret edits) → A.
    const c1 = await issues.createIssue({ userId: owner }, a, { title: 'Open title' });
    if (!c1.ok) throw new Error('setup');
    const id = c1.issue.id;
    expect((await issues.moveIssue({ userId: owner }, a, id, b)).ok).toBe(true);
    expect((await issues.updateIssueFields({ userId: both }, b, id, { title: secretTitle, stateId: st.id, addLabelIds: [lbl.id] })).ok).toBe(true);
    expect((await issues.updateIssueFields({ userId: both }, b, id, { title: 'Final title' })).ok).toBe(true);
    expect((await issues.moveIssue({ userId: both }, b, id, a)).ok).toBe(true);

    const leaksB = (txt: string) => [bRow.key, b, secretTitle, secretState, secretLabel].filter((n) => txt.includes(n));
    const aTimeline = JSON.stringify((await loadIssueTimeline(a, id, aOnly)).activities);
    expect(leaksB(aTimeline)).toEqual([]);
    expect(aTimeline).toContain('activity in another project');
    expect(aTimeline).toContain('Open title');
    const scopeA = (await resolveAuditScope('project', a, aOnly))!;
    expect(leaksB(JSON.stringify((await loadAuditLogView(scopeA, {}, '/audit')).rows))).toEqual([]);
    expect(leaksB(await auditExport(aOnly, a))).toEqual([]);

    // Audit filters never match collapsed rows (784384c).
    const [old] = await db.select({ key: sql<string>`${activities.data} ->> 'key'` }).from(activities).where(and(eq(activities.ticketId, id), like(sql`${activities.data} ->> 'key'`, `${bRow.key}-%`))).limit(1);
    expect((await loadAuditLogView(scopeA, { issue: old.key }, '/audit')).rows).toEqual([]);
    for (const q of [{ actor: both }, { category: 'issues' }]) {
      const rows = (await loadAuditLogView(scopeA, q, '/audit')).rows;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.filter((r) => r.type === 'issue.activity_elsewhere')).toEqual([]);
      expect(leaksB(JSON.stringify(rows))).toEqual([]);
    }
    expect(await auditExport(aOnly, a, `&issue=${old.key}`)).toContain('"count":0');
    expect(leaksB(JSON.stringify((await loadIssueTimeline(a, id, both)).activities))).toEqual([bRow.key, b, secretTitle, secretState, secretLabel]);

    // Webhooks & Slack for A never name B; B never names A.
    const pending = await db.select({ id: activities.id, projectId: activities.webhookPendingProjectId, ticketId: activities.ticketId, actorId: activities.actorId, type: activities.type, data: activities.data, createdAt: activities.createdAt }).from(activities).where(inArray(activities.webhookPendingProjectId, [a, b]));
    await deliverWebhooks(pending.map((r) => ({ ...r, data: r.data ?? {} }) as StoredIssueEvent));
    const hooks = await db.select().from(webhooks).where(inArray(webhooks.projectId, [a, b]));
    const hookOf = (p: string) => hooks.find((h) => h.projectId === p)!.id;
    const dels = await db.select().from(webhookDeliveries).where(inArray(webhookDeliveries.webhookId, [hookOf(a), hookOf(b)]));
    expect(leaksB(JSON.stringify(dels.filter((d) => d.webhookId === hookOf(a)).map((d) => d.payload)))).toEqual([]);
    const bPayloads = JSON.stringify(dels.filter((d) => d.webhookId === hookOf(b)).map((d) => d.payload));
    expect(bPayloads).not.toContain(a);
    expect(bPayloads).not.toContain(`"${aRow.key}-`);

    const aMoves = (await db.select().from(activities).where(and(eq(activities.projectId, a), eq(activities.type, 'issue.moved')))).map((r) => ({ ...r, data: r.data ?? {} }) as StoredIssueEvent);
    const slackPosts = await captureSlack(() => postToSlack(aMoves));
    expect(leaksB(slackPosts.join('\n'))).toEqual([]);

    // Reverse A → B read by B-only viewer + exact timestamp tie fails closed.
    const c2 = await issues.createIssue({ userId: owner }, a, { title: 'Second' });
    if (!c2.ok) throw new Error('setup');
    await issues.updateIssueFields({ userId: owner }, a, c2.issue.id, { title: 'Retitled in A' });
    await issues.updateIssueFields({ userId: owner }, a, c2.issue.id, { title: 'Carried title' });
    await issues.moveIssue({ userId: owner }, a, c2.issue.id, b);
    const bOnlyTl = JSON.stringify((await loadIssueTimeline(b, c2.issue.id, bOnly)).activities);
    expect([`${aRow.key}-`, a, 'Retitled in A'].filter((n) => bOnlyTl.includes(n))).toEqual([]);
    expect(bOnlyTl).toContain('moved from another project');
    const at = new Date('2026-11-12T12:00:00Z');
    expect(recordedIn({ id: 'r', createdAt: at, ticketId: 't', projectId: 'Q' }, [{ id: 'm1', at: at.getTime(), from: 'P', to: 'Q' }]).sort()).toEqual(['P', 'Q']);
  });
});

describe.skipIf(!localDb)('durable webhook, Slack, VCS & SLA event commits', () => {
  it('delivers durable events once under racing sweeps and never leaks post-move edits to source webhooks or Slack', async () => {
    const [owner, insider] = await Promise.all([makeUser('wh-o'), makeUser('secret-assignee-name')]);
    const [src, dst] = await Promise.all([makeProject(owner, 'WHS'), makeProject(owner, 'WHD', [insider])]);
    const [hookSrc, hookDst] = [uid(), uid()];
    await db.insert(webhooks).values([
      { id: hookSrc, projectId: src, url: hookUrl, secret: 'shh', events: ['issue.created'], createdAt: new Date() },
      { id: hookDst, projectId: dst, url: hookUrl, secret: 'shh', events: [], createdAt: new Date() },
    ]);
    await db.update(projects).set({ slackWebhookUrl: `${SLACK_URL_PREFIX}services/T0/B0/x`, slackEvents: ['commented'] }).where(eq(projects.id, src));

    const created = await issues.createIssue({ userId: owner }, src, { title: 'Public title' });
    if (!created.ok) throw new Error('setup');
    const [createdEv] = await eventsOf(created.issue.id, 'issue.created');
    expect(createdEv.webhookPendingProjectId).toBe(src);

    // Comment commits atomically with comment.created (Astra #4), then issue moves to private dst & is edited.
    const cm = await createCommentAs({ userId: owner }, src, { ticketId: created.issue.id, body: 'Public comment' });
    if (!cm.ok) throw new Error('setup');
    const [cmEv] = await eventsOf(created.issue.id, 'comment.created');
    expect(cmEv.webhookPendingProjectId).toBe(src);

    expect((await issues.moveIssue({ userId: owner }, src, created.issue.id, dst)).ok).toBe(true);
    expect((await issues.updateIssueFields({ userId: owner }, dst, created.issue.id, { title: 'Secret private title', assigneeId: insider })).ok).toBe(true);
    expect((await updateCommentAs({ userId: owner }, dst, { commentId: cm.comment.id, body: 'Secret private comment' })).ok).toBe(true);

    // Racing sweeps deliver src's created event once, to src (Astra #5), with no dst data leaked.
    const swept = await Promise.all([sweepPendingEvents({ now: later(), projectIds: [src, dst] }), sweepPendingEvents({ now: later(), projectIds: [src, dst] })]);
    expect(swept.some((n) => n > 0)).toBe(true);
    const rowsSrc = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhookId, hookSrc));
    expect(rowsSrc.map((r) => r.eventType)).toEqual(['issue.created']);
    expect(received.filter((r) => r.delivery === createdEv.id)).toHaveLength(1);
    const payloadSrc = rowsSrc[0].payload as unknown as WebhookPayload;
    expect(payloadSrc.issue).toBeNull();
    expect(JSON.stringify(payloadSrc)).not.toContain('Secret private');
    expect(JSON.stringify(payloadSrc)).not.toContain(insider);

    // Repeating sweep sends nothing; dst gets its own updated event; Slack posts original comment only.
    await sweepPendingEvents({ now: later(), projectIds: [src, dst] });
    expect(received.filter((r) => r.delivery === createdEv.id)).toHaveLength(1);
    const rowsDst = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhookId, hookDst));
    expect(rowsDst.some((r) => r.eventType === 'issue.updated')).toBe(true);

    const slackPosts = await captureSlack(() => postToSlack([{ ...cmEv, projectId: src }]));
    expect(slackPosts).toHaveLength(1);
    expect(slackPosts[0]).toContain('Public comment');
    expect(slackPosts[0]).not.toContain('Secret private');
  });

  it('commits mutations atomically with events for commitWithEvents, PR sync, closing commits & SLA jobs', async () => {
    const user = await makeUser('evd'), projectId = await makeProject(user, 'EVD');
    const [pRow] = await db.select({ id: projects.id, ticketKey: projects.ticketKey }).from(projects).where(eq(projects.id, projectId));
    const vcsProj = { ...pRow, prOpenStateId: null, prMergeStateId: null };

    // commitWithEvents rolls back mutation on event failure.
    const stateId = uid();
    await expect(
      commitWithEvents(
        [db.insert(workflowStates).values({ id: stateId, projectId, name: 'Rev', type: 'started', color: '#888', position: 9, createdAt: new Date() })],
        [{ projectId: uid(), ticketId: null, actorId: user, type: 'workflow_state.created' }],
      ),
    ).rejects.toThrow();
    expect(await db.select().from(workflowStates).where(eq(workflowStates.id, stateId))).toEqual([]);

    // PR sync rolls back PR row if github.pr_linked fails, then commits once.
    const c1 = await issues.createIssue({ userId: user }, projectId, { title: 'Linked' });
    if (!c1.ok) throw new Error('setup');
    const pr = { provider: 'github' as const, repo: 'acme/app', number: 7, title: `Fix ${c1.issue.key}`, body: null, url: 'https://github.com/acme/app/pull/7', state: 'open' as const, draft: true, branch: null, author: null, mergedAt: null, updatedAt: null };
    const guard = `refuse_pr_ev_${c1.issue.id.replaceAll('-', '')}`;
    await db.execute(sql.raw(`create function ${guard}() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`));
    await db.execute(sql.raw(`create trigger ${guard} before insert on activity for each row when (new.type = 'github.pr_linked' and new.ticket_id = '${c1.issue.id}') execute function ${guard}()`));
    try {
      await syncPullRequest(vcsProj, pr, 'updated').catch(() => undefined);
      expect(await db.select().from(githubPullRequests).where(eq(githubPullRequests.ticketId, c1.issue.id))).toEqual([]);
    } finally {
      await db.execute(sql.raw(`drop trigger ${guard} on activity`));
      await db.execute(sql.raw(`drop function ${guard}()`));
    }
    await syncPullRequest(vcsProj, pr, 'updated');
    await syncPullRequest(vcsProj, pr, 'updated');
    expect(await eventsOf(c1.issue.id, 'github.pr_linked')).toHaveLength(1);

    // Closing commit orders github.commit_closed 1ms after issue.updated.
    await syncClosingCommits(vcsProj, { provider: 'github', repo: 'acme/app', commits: [{ id: 'abcdef1234567890', message: `Fixes ${c1.issue.key}`, url: 'https://example.test/c' }] });
    const [[closed], [updated]] = [await eventsOf(c1.issue.id, 'github.commit_closed'), await eventsOf(c1.issue.id, 'issue.updated')];
    expect(closed.createdAt.getTime() - updated.createdAt.getTime()).toBe(1);
    const tlOrder = (await loadIssueTimeline(projectId, c1.issue.id, user)).activities.map((x) => x.type).filter((t) => t === 'github.commit_closed' || t === 'issue.updated');
    expect(tlOrder).toEqual(['issue.updated', 'github.commit_closed']);

    // SLA breach commits once & applyPolicyToOpenIssues writes project.sla_policy_applied with count.
    const [s1, s2] = await Promise.all([issues.createIssue({ userId: user }, projectId, { title: 'S1', priority: 'high' }), issues.createIssue({ userId: user }, projectId, { title: 'S2', priority: 'low' })]);
    if (!s1.ok || !s2.ok) throw new Error('setup');
    const now = new Date();
    await db.update(tickets).set({ slaDueAt: new Date(now.getTime() - 60_000) }).where(eq(tickets.id, s1.issue.id));
    await runSlaJob(now, projectId);
    await runSlaJob(new Date(now.getTime() + 1000), projectId);
    const breached = await eventsOf(s1.issue.id, 'issue.sla_breached');
    expect(breached).toHaveLength(1);
    expect((await db.select({ at: tickets.slaBreachedAt }).from(tickets).where(eq(tickets.id, s1.issue.id)))[0].at?.getTime()).toBe(breached[0].createdAt.getTime());

    await db.update(projects).set({ slaPolicy: { high: 4 } }).where(eq(projects.id, projectId));
    expect(await applyPolicyToOpenIssues(projectId, user)).toBe(1);
    const applied = await db.select().from(activities).where(and(eq(activities.projectId, projectId), eq(activities.type, 'project.sla_policy_applied')));
    expect(applied).toMatchObject([{ actorId: user, data: { count: 1 } }]);
  });
});
