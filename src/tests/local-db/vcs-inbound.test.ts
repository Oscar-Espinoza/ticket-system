// Durable inbound VCS webhooks: signature check, retry/dedup, stale snapshot
// ordering, MAX_ATTEMPTS & lease expiry, and superseded runner safety (cb92b76).
import { describe, expect, it, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';

const afterTasks: (() => unknown)[] = [];
vi.mock('@/lib/kit/request', async (orig) => ({ ...(await orig<typeof import('@/lib/kit/request')>()), after: (t: () => unknown) => { afterTasks.push(t); } }));

const statusHandler = vi.hoisted(() => ({ hang: false, calls: 0, onCall: null as null | (() => void), release: [] as (() => void)[] }));
vi.mock('@/lib/github/sync', async (orig) => {
  const real = await orig<typeof import('@/lib/github/sync')>();
  return {
    ...real,
    syncStatus: (...args: Parameters<typeof real.syncStatus>) => {
      statusHandler.calls++;
      statusHandler.onCall?.();
      return statusHandler.hang ? new Promise<void>((r) => statusHandler.release.push(r)) : real.syncStatus(...args);
    },
  };
});

import { db } from '@/lib/db';
import { activities, githubPullRequests, projects, tickets, vcsWebhookDeliveries, workflowStates } from '@/db/schema';
import { MAX_ATTEMPTS } from '@/lib/integrations/outgoing-webhooks';
import * as issues from '@/lib/issue-service';
import { hmacHex } from '@/lib/server/secrets';
import { recordInbound, retryInbound } from '@/lib/vcs/inbound';
import { POST } from '../../routes/api/webhooks/github/+server';
import { localDb, makeProject, makeUser } from './fixtures';
import { githubSyncCases } from './github-sync-cases';

const SECRET = 'github-hook-secret';
const EPOCH = new Date(0);
const post = (request: Request) => POST({ request } as never);
const later = () => new Date(Date.now() + 24 * 60 * 60_000);

async function refusePrWrites(projectId: string) {
  const g = `refuse_pr_${projectId.replaceAll('-', '')}`;
  await db.execute(sql.raw(`create function ${g}() returns trigger language plpgsql as $$ begin raise exception 'transient'; end $$`));
  await db.execute(sql.raw(`create trigger ${g} before insert or update on github_pull_request for each row when (new.project_id = '${projectId}') execute function ${g}()`));
  return async () => {
    await db.execute(sql.raw(`drop trigger ${g} on github_pull_request`));
    await db.execute(sql.raw(`drop function ${g}()`));
  };
}

const ghReq = (body: string, delivery: string, secret = SECRET) =>
  new Request('http://localhost/api/webhooks/github', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-github-event': 'pull_request', 'x-github-delivery': delivery, 'x-hub-signature-256': `sha256=${hmacHex(body, secret)}` },
    body,
  });

const prPayload = (repo: string, number: number, action: string, state: 'open' | 'closed', opts: { merged?: boolean; draft?: boolean; minute?: number | null; ref: string }) => {
  const at = (m: number) => new Date(Date.UTC(2026, 10, 12, 10, m)).toISOString();
  return JSON.stringify({
    action, repository: { full_name: repo },
    pull_request: {
      number, title: `Fix ${opts.ref}`, body: null, html_url: `https://github.com/${repo}/pull/${number}`,
      state, draft: Boolean(opts.draft), merged: Boolean(opts.merged), merged_at: opts.merged ? at(opts.minute ?? 59) : null,
      ...(opts.minute == null ? {} : { updated_at: at(opts.minute) }),
      head: { ref: `feat-${number}` }, user: { login: 'octocat' },
    },
  });
};

async function deliver(body: string, delivery = crypto.randomUUID()) {
  afterTasks.length = 0;
  expect((await post(ghReq(body, delivery))).status).toBe(202);
  for (const t of afterTasks.splice(0)) await t();
}

async function failOnce(projectId: string, body: string, delivery = crypto.randomUUID()) {
  const clean = await refusePrWrites(projectId);
  try { await deliver(body, delivery); } finally { await clean(); }
}

async function claimAndHang(now: Date) {
  let started = false;
  const hit = new Promise<void>((r) => (statusHandler.onCall = r)).then(() => { started = true; });
  const run = retryInbound({ now, limit: 1 });
  await Promise.race([hit, run.then(() => { if (!started) throw new Error('claimed nothing'); })]);
  statusHandler.onCall = null;
  return { run };
}

describe.skipIf(!localDb)('inbound provider webhook durability & ordering', () => {
  it('verifies signature, stores before 202, deduplicates redeliveries & retries exactly once', async () => {
    const user = await makeUser('inb'), projectId = await makeProject(user, 'INB');
    const repo = `acme/inb-${projectId.slice(0, 8)}`;
    await db.update(projects).set({ githubRepo: repo, githubWebhookSecret: SECRET }).where(eq(projects.id, projectId));
    const created = await issues.createIssue({ userId: user }, projectId, { title: 'Ship' });
    if (!created.ok) throw new Error('setup');
    const body = prPayload(repo, 42, 'opened', 'open', { ref: created.issue.key });
    const delivery = crypto.randomUUID();
    const rowsOf = () => db.select().from(vcsWebhookDeliveries).where(eq(vcsWebhookDeliveries.projectId, projectId));
    const linked = async () => (await db.select().from(activities).where(and(eq(activities.ticketId, created.issue.id), eq(activities.type, 'github.pr_linked')))).length;

    expect((await post(ghReq(body, crypto.randomUUID(), 'wrong'))).status).toBe(403);
    expect(await rowsOf()).toEqual([]);

    await failOnce(projectId, body, delivery);
    expect((await rowsOf())[0]).toMatchObject({ attempts: 1, processedAt: null, error: expect.stringContaining('transient') });
    expect(await linked()).toBe(0);

    // Duplicate delivery id doesn't add a second row; racing sweeps complete it once.
    afterTasks.length = 0;
    expect((await post(ghReq(body, delivery))).status).toBe(202);
    expect(await rowsOf()).toHaveLength(1);
    const claimed = await Promise.all([retryInbound({ now: later() }), retryInbound({ now: later() })]);
    expect(claimed.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(1);
    const [done] = await rowsOf();
    expect(done).toMatchObject({ attempts: 2, nextAttemptAt: null, error: null });
    expect(done.processedAt).not.toBeNull();
    expect(await linked()).toBe(1);
    await retryInbound({ now: new Date(later().getTime() + 86_400_000) });
    expect(await linked()).toBe(1);
  });

  it('prevents stale retried deliveries from reverting merges, drafts, hand moves, or same-second closes (6c06a68, cb92b76)', async () => {
    const user = await makeUser('inb-ord'), projectId = await makeProject(user, 'ORD');
    const repo = `acme/ord-${projectId.slice(0, 8)}`;
    await db.update(projects).set({ githubRepo: repo, githubWebhookSecret: SECRET }).where(eq(projects.id, projectId));
    const link = async (n: number) => (await db.select().from(githubPullRequests).where(and(eq(githubPullRequests.projectId, projectId), eq(githubPullRequests.number, n))))[0];
    const stateName = async (id: string) => (await db.select({ name: workflowStates.name }).from(tickets).innerJoin(workflowStates, eq(workflowStates.id, tickets.stateId)).where(eq(tickets.id, id)))[0].name;
    const mk = async (title: string) => { const r = await issues.createIssue({ userId: user }, projectId, { title }); if (!r.ok) throw new Error('setup'); return r.issue; };
    const [todo] = await db.select({ id: workflowStates.id }).from(workflowStates).where(and(eq(workflowStates.projectId, projectId), eq(workflowStates.name, 'Todo')));

    // Merged is terminal; reopened by hand stays Todo when stale opened retries.
    const i1 = await mk('Merge');
    await failOnce(projectId, prPayload(repo, 7, 'opened', 'open', { minute: null, ref: i1.key }));
    await deliver(prPayload(repo, 7, 'closed', 'closed', { merged: true, minute: null, ref: i1.key }));
    await issues.updateIssueFields({ userId: user }, projectId, i1.id, { stateId: todo.id });
    await retryInbound({ now: later(), limit: 200 });
    expect(await link(7)).toMatchObject({ state: 'merged' });
    expect(await stateName(i1.id)).toBe('Todo');
    await deliver(prPayload(repo, 7, 'edited', 'closed', { merged: true, minute: null, ref: i1.key }));
    expect(await db.select().from(activities).where(and(eq(activities.ticketId, i1.id), eq(activities.type, 'github.pr_merged')))).toHaveLength(1);

    // Closed→reopened applies; stale closed does not undo newer reopened.
    await deliver(prPayload(repo, 8, 'opened', 'open', { minute: 10, ref: i1.key }));
    await deliver(prPayload(repo, 8, 'closed', 'closed', { minute: 11, ref: i1.key }));
    await deliver(prPayload(repo, 8, 'reopened', 'open', { minute: 12, ref: i1.key }));
    expect(await link(8)).toMatchObject({ state: 'open' });
    await failOnce(projectId, prPayload(repo, 8, 'closed', 'closed', { minute: 13, ref: i1.key }));
    await deliver(prPayload(repo, 8, 'reopened', 'open', { minute: 14, ref: i1.key }));
    await retryInbound({ now: later(), limit: 200 });
    expect(await link(8)).toMatchObject({ state: 'open' });

    // Stale opened doesn't revert converted_to_draft, synchronize+hand-move, or same-second close.
    const [i2, i3, i4] = await Promise.all([mk('Draft'), mk('Hand'), mk('Tie')]);
    await failOnce(projectId, prPayload(repo, 21, 'opened', 'open', { minute: 10, ref: i2.key }));
    await deliver(prPayload(repo, 21, 'converted_to_draft', 'open', { draft: true, minute: 11, ref: i2.key }));
    await failOnce(projectId, prPayload(repo, 22, 'opened', 'open', { minute: 10, ref: i3.key }));
    await deliver(prPayload(repo, 22, 'synchronize', 'open', { minute: 11, ref: i3.key }));
    await issues.updateIssueFields({ userId: user }, projectId, i3.id, { stateId: todo.id });
    await failOnce(projectId, prPayload(repo, 23, 'opened', 'open', { minute: 30, ref: i4.key }));
    await deliver(prPayload(repo, 23, 'closed', 'closed', { minute: 30, ref: i4.key }));
    await retryInbound({ now: later(), limit: 200 });
    expect(await link(21)).toMatchObject({ state: 'open', draft: true });
    expect(await stateName(i3.id)).toBe('Todo');
    expect(await link(23)).toMatchObject({ state: 'closed' });
    await deliver(prPayload(repo, 23, 'reopened', 'open', { minute: 30, ref: i4.key }));
    expect(await link(23)).toMatchObject({ state: 'open' });
  });

  it('caps retries at MAX_ATTEMPTS, guards active leases on redeliver, and ignores superseded runs (084da1f, cb92b76)', async () => {
    const user = await makeUser('inb-lse'), p1 = await makeProject(user, 'ATT'), p2 = await makeProject(user, 'LSE');
    const d1 = crypto.randomUUID();
    const rec = () => recordInbound({ provider: 'github', deliveryId: d1, event: 'status', payload: {}, targets: [{ projectId: p1 }] });
    const rowOf = async (p: string) => (await db.select().from(vcsWebhookDeliveries).where(eq(vcsWebhookDeliveries.projectId, p)))[0];
    try {
      expect(await rec()).toHaveLength(1);
      expect(await rec()).toEqual([]);
      await db.update(vcsWebhookDeliveries).set({ attempts: MAX_ATTEMPTS - 1, nextAttemptAt: EPOCH }).where(eq(vcsWebhookDeliveries.projectId, p1));
      statusHandler.hang = true;
      statusHandler.calls = 0;
      await claimAndHang(new Date(EPOCH.getTime() + 1000));
      expect(statusHandler.calls).toBe(1);
      const leased = await rowOf(p1);
      await db.update(vcsWebhookDeliveries).set({ nextAttemptAt: new Date(Date.now() + 60_000) }).where(eq(vcsWebhookDeliveries.projectId, p1));
      expect(await rec()).toEqual([]);
      await db.update(vcsWebhookDeliveries).set({ nextAttemptAt: leased.nextAttemptAt }).where(eq(vcsWebhookDeliveries.projectId, p1));
      await retryInbound({ now: new Date(EPOCH.getTime() + 60 * 60_000), limit: 50 });
      expect(await rowOf(p1)).toMatchObject({ attempts: MAX_ATTEMPTS, processedAt: null, nextAttemptAt: null, error: expect.stringContaining('gave up') });
      statusHandler.hang = false;
      expect(await rec()).toHaveLength(1);
      expect(await rowOf(p1)).toMatchObject({ attempts: 1, error: null });

      // Superseded run outliving its lease writes nothing when it finishes.
      await recordInbound({ provider: 'github', deliveryId: crypto.randomUUID(), event: 'status', payload: {}, targets: [{ projectId: p2 }] });
      await db.update(vcsWebhookDeliveries).set({ nextAttemptAt: EPOCH }).where(eq(vcsWebhookDeliveries.projectId, p2));
      statusHandler.hang = true;
      statusHandler.release = [];
      const first = await claimAndHang(new Date(EPOCH.getTime() + 1000));
      await claimAndHang(new Date(EPOCH.getTime() + 60 * 60_000));
      expect(await rowOf(p2)).toMatchObject({ attempts: 3, processedAt: null });
      statusHandler.release[0]();
      await first.run;
      expect(await rowOf(p2)).toMatchObject({ attempts: 3, processedAt: null, error: null });
    } finally {
      statusHandler.hang = false;
      await db.delete(vcsWebhookDeliveries).where(eq(vcsWebhookDeliveries.projectId, p1));
      await db.delete(vcsWebhookDeliveries).where(eq(vcsWebhookDeliveries.projectId, p2));
    }
  });
});

// Both suites run global retry sweeps (including simulated future times).
// Keep them in one Vitest file so neither worker can claim the other's rows.
describe.skipIf(!localDb)('GitHub PR ordering and retries', () => githubSyncCases(afterTasks));
