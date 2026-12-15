// Exercise real PR writes and webhook retries without GitHub or event fan-out.
import { and, eq, isNull } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';

import { activities, githubPullRequests, projects, tickets, vcsWebhookDeliveries, workflowStates } from '@/db/schema';
import { db } from '@/lib/db';
import { syncCheckRun, syncPullRequest, type PullRequestPayload } from '@/lib/github/sync';
import * as issues from '@/lib/issue-service';
import { MAX_ATTEMPTS } from '@/lib/integrations/outgoing-webhooks';
import { pruneInbound, retryInbound } from '@/lib/vcs/inbound';
import { hmacHex } from '@/lib/server/secrets';
import { vcsProjectColumns } from '@/lib/vcs/project';
import { POST } from '../../routes/api/webhooks/github/+server';
import { makeProject, makeUser } from './fixtures';

async function githubFixture(afterTasks: (() => unknown)[]) {
  const userId = await makeUser('ghsync');
  const id = await makeProject(userId, 'GHS');
  const repo = `org/repo-${id}`;
  const [project] = await db.update(projects)
    .set({ githubRepo: repo, githubWebhookSecret: 'secret', githubWebhookId: id })
    .where(eq(projects.id, id))
    .returning({ ...vcsProjectColumns, githubConnectedById: projects.githubConnectedById });
  const create = async () => {
    const result = await issues.createIssue({ userId }, id, { title: 'Ship' });
    if (!result.ok) throw new Error(result.error);
    return result.issue;
  };
  const issue = await create();
  const payload = (action: string, minute: number, title = issue.key, number = 42): PullRequestPayload => {
    const at = new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
    return {
      action, repository: { full_name: repo },
      pull_request: {
        number, title, body: null, html_url: `https://github.com/${repo}/pull/${number}`,
        state: action === 'closed' ? 'closed' : 'open', merged: action === 'closed',
        updated_at: at, merged_at: action === 'closed' ? at : null,
        head: { ref: 'feature' }, user: null,
      },
    };
  };
  const checks = async () => syncCheckRun(project, {
    action: 'completed', repository: { full_name: repo },
    check_run: {
      head_sha: 'abc', status: 'completed', conclusion: 'success',
      pull_requests: [{ number: 42 }], check_suite: { head_branch: 'feature' },
    },
  });
  const links = () => db.select().from(githubPullRequests).where(eq(githubPullRequests.projectId, id));
  const events = (ticketId: string, type: string) => db.select().from(activities)
    .where(and(eq(activities.ticketId, ticketId), eq(activities.type, type)));
  const state = async (ticketId: string) =>
    (await db.select({ id: tickets.stateId }).from(tickets).where(eq(tickets.id, ticketId)))[0].id;
  const enqueue = async (body: PullRequestPayload, deliveryId = crypto.randomUUID()) => {
    afterTasks.length = 0;
    const raw = JSON.stringify(body);
    const request = new Request('http://localhost/api/webhooks/github', {
      method: 'POST',
      headers: {
        'x-github-event': 'pull_request', 'x-github-delivery': deliveryId,
        'x-github-hook-id': id, 'x-hub-signature-256': `sha256=${hmacHex(raw, 'secret')}`,
      },
      body: raw,
    });
    expect((await POST({ request } as never)).status).toBe(202);
    return afterTasks.shift()!;
  };
  return { project, userId, issue, create, payload, checks, links, state, events, enqueue };
}

export function githubSyncCases(afterTasks: (() => unknown)[]) {
  const setup = () => githubFixture(afterTasks);

  it('rejects an old snapshot even for a ticket absent from the newer snapshot', async () => {
    const { project, create, payload, links, events, state } = await setup();
    const other = await create();
    await syncPullRequest(project, payload('closed', 2));
    await syncPullRequest(project, payload('opened', 1, other.key));
    expect(await links()).toHaveLength(1);
    expect(await events(other.id, 'github.pr_linked')).toHaveLength(0);
    expect(await state(other.id)).toBe(other.stateId);
  });

  it('includes links added after the initial lookup when a newer snapshot wins the lock second', async () => {
    const { project, issue, create, payload, links, events } = await setup();
    const other = await create();
    const batch = db.batch.bind(db);
    const spy = vi.spyOn(db, 'batch').mockImplementationOnce((async (queries: Parameters<typeof db.batch>[0]) => {
      await syncPullRequest(project, payload('opened', 1, other.key));
      return batch(queries);
    }) as unknown as typeof db.batch);
    try {
      await syncPullRequest(project, payload('closed', 2, issue.key));
    } finally {
      spy.mockRestore();
    }
    expect((await links()).map((link) => link.state)).toEqual(['merged', 'merged']);
    expect(await events(other.id, 'github.pr_merged')).toHaveLength(1);
  });

  it('replans when a referenced ticket moves to another project before the batch', async () => {
    const { project, issue, userId, payload, links, events } = await setup();
    const otherProject = await makeProject(userId, 'GHT');
    const batch = db.batch.bind(db);
    const spy = vi.spyOn(db, 'batch').mockImplementationOnce((async (queries: Parameters<typeof db.batch>[0]) => {
      const move = await issues.moveIssue({ userId }, project.id, issue.id, otherProject);
      expect(move.ok).toBe(true);
      return batch(queries);
    }) as unknown as typeof db.batch);
    try {
      await syncPullRequest(project, payload('opened', 1));
    } finally {
      spy.mockRestore();
    }
    expect(await links()).toHaveLength(0);
    expect(await events(issue.id, 'github.pr_linked')).toHaveLength(0);
  });

  it('finishes a first-link move after a failure between the PR commit and the ticket update', async () => {
    const { project, issue, payload, enqueue, links, state, events, userId } = await setup();
    const run = await enqueue(payload('edited', 1));
    const fail = vi.spyOn(issues, 'updateIssueFields').mockRejectedValueOnce(new Error('simulated interruption'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await run();
      expect(fail).toHaveBeenCalledOnce();
    } finally {
      fail.mockRestore();
      log.mockRestore();
    }
    expect(await links()).toHaveLength(1);
    expect(await state(issue.id)).toBe(issue.stateId);
    await db.update(vcsWebhookDeliveries).set({ nextAttemptAt: new Date(0) })
      .where(eq(vcsWebhookDeliveries.projectId, project.id));
    await retryInbound();
    expect(await state(issue.id)).not.toBe(issue.stateId);
    expect(await events(issue.id, 'github.pr_linked')).toHaveLength(1);
    // Another edit after a manual move must not reapply the first edit.
    await issues.updateIssueFields({ userId }, project.id, issue.id, { stateId: issue.stateId });
    await (await enqueue(payload('edited', 2)))();
    expect(await state(issue.id)).toBe(issue.stateId);
  });

  it.each(['sweep', 'redelivery'])('preserves a manual reopen when a completed move is retried by %s', async (via) => {
    const { project, issue, payload, enqueue, state, userId } = await setup();
    const deliveryId = crypto.randomUUID();
    const body = payload('closed', 1);
    await (await enqueue(body, deliveryId))();
    expect(await state(issue.id)).not.toBe(issue.stateId);
    await issues.updateIssueFields({ userId }, project.id, issue.id, { stateId: issue.stateId });
    // Simulate losing the final processedAt write after committing the issue change.
    await db.update(vcsWebhookDeliveries).set({
      processedAt: null, nextAttemptAt: new Date(0), attempts: via === 'sweep' ? 1 : MAX_ATTEMPTS,
    }).where(eq(vcsWebhookDeliveries.projectId, project.id));
    if (via === 'sweep') await retryInbound();
    else await (await enqueue(body, deliveryId))();
    expect(await state(issue.id)).toBe(issue.stateId);
  });

  it('still completes a queued merge after a different PR advances the ticket', async () => {
    const { project, issue, payload, enqueue, state } = await setup();
    await enqueue(payload('closed', 2));
    // The runner dies before processing. Another delivery moves the ticket
    // to In Progress, which remains eligible for the pending merge.
    await syncPullRequest(project, payload('opened', 1, issue.key, 43));
    const started = await state(issue.id);
    expect(started).not.toBe(issue.stateId);
    await db.update(vcsWebhookDeliveries).set({ nextAttemptAt: new Date(0) })
      .where(eq(vcsWebhookDeliveries.projectId, project.id));
    await retryInbound();
    expect(await state(issue.id)).not.toBe(started);
  });

  it('does not move a concurrently merged ticket back to In Progress', async () => {
    const { project, issue, payload, enqueue, state } = await setup();
    const run = await enqueue(payload('opened', 1));
    const update = issues.updateIssueFields;
    let done = '';
    const spy = vi.spyOn(issues, 'updateIssueFields').mockImplementationOnce(async (...args) => {
      await syncPullRequest(project, payload('closed', 2));
      done = await state(issue.id);
      return update(...args);
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await run();
    } finally {
      log.mockRestore();
      spy.mockRestore();
    }
    expect(done).toBeTruthy();
    expect(await state(issue.id)).toBe(done);
    const [row] = await db.select().from(vcsWebhookDeliveries).where(eq(vcsWebhookDeliveries.projectId, project.id));
    expect(row.processedAt).toBeNull();
    await db.update(vcsWebhookDeliveries).set({ nextAttemptAt: new Date(0) }).where(eq(vcsWebhookDeliveries.id, row.id));
    await retryInbound();
    expect(await state(issue.id)).toBe(done);
  });

  it.each(['opened', 'closed', 'edited', 'ready_for_review'])('finishes an interrupted %s move after a newer PR snapshot', async (action) => {
    const { project, issue, payload, enqueue, links, state, events } = await setup();
    // Already linked PRs cannot rely on a new link for recovery.
    if (action === 'closed' || action === 'ready_for_review') {
      const draft = payload('opened', 0);
      draft.pull_request.draft = true;
      await syncPullRequest(project, draft);
    }
    const run = await enqueue(payload(action, 1));
    const update = issues.updateIssueFields;
    const spy = vi.spyOn(issues, 'updateIssueFields').mockImplementationOnce(async (...args) => {
      await db.update(tickets).set({ title: 'Concurrent edit' }).where(eq(tickets.id, issue.id));
      return update(...args);
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await run();
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
      log.mockRestore();
    }
    expect(await state(issue.id)).toBe(issue.stateId);
    const newer = payload(action === 'closed' ? 'closed' : 'synchronize', 2, issue.key + ' newer');
    if (action === 'closed') newer.action = 'edited';
    await (await enqueue(newer))();
    const where = eq(vcsWebhookDeliveries.projectId, project.id);
    await db.update(vcsWebhookDeliveries).set({ nextAttemptAt: new Date(0) })
      .where(and(where, isNull(vcsWebhookDeliveries.processedAt)));
    await retryInbound();
    const [result] = await db.select().from(workflowStates).where(eq(workflowStates.id, await state(issue.id)));
    expect(result.type).toBe(action === 'closed' ? 'completed' : 'started');
    expect((await links())[0].title).toBe(issue.key + ' newer');
    expect((await events(issue.id, 'issue.updated'))).toHaveLength(1);
    expect((await db.select().from(vcsWebhookDeliveries).where(where)).every((r) => r.processedAt)).toBe(true);
  });

  it.each(['closed', 'draft'])('cancels an interrupted open move when the PR becomes %s', async (kind) => {
    const { project, issue, payload, enqueue, state } = await setup();
    const run = await enqueue(payload('opened', 1));
    const fail = vi.spyOn(issues, 'updateIssueFields').mockRejectedValueOnce(new Error('interrupted'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await run();
      expect(fail).toHaveBeenCalledOnce();
    } finally {
      fail.mockRestore();
      log.mockRestore();
    }
    const newer = payload(kind === 'closed' ? 'closed' : 'converted_to_draft', 2);
    newer.pull_request.merged = false;
    newer.pull_request.merged_at = null;
    newer.pull_request.draft = kind === 'draft';
    await (await enqueue(newer))();
    await db.update(vcsWebhookDeliveries).set({ nextAttemptAt: new Date(0) })
      .where(and(eq(vcsWebhookDeliveries.projectId, project.id), isNull(vcsWebhookDeliveries.processedAt)));
    await retryInbound();
    expect(await state(issue.id)).toBe(issue.stateId);
  });

  it('keeps an old delivery during its final active lease', async () => {
    const { project, payload, enqueue } = await setup();
    await enqueue(payload('opened', 1));
    const where = eq(vcsWebhookDeliveries.projectId, project.id);
    await db.update(vcsWebhookDeliveries).set({ attempts: MAX_ATTEMPTS, createdAt: new Date(0) }).where(where);
    await pruneInbound();
    expect(await db.select().from(vcsWebhookDeliveries).where(where)).toHaveLength(1);
    await db.update(vcsWebhookDeliveries).set({ nextAttemptAt: null }).where(where);
    await pruneInbound();
    expect(await db.select().from(vcsWebhookDeliveries).where(where)).toHaveLength(0);
  });

  it('ignores out-of-range issue numbers alongside a real reference', async () => {
    const { project, issue, payload, links } = await setup();
    await syncPullRequest(project, payload('opened', 1, `${issue.key} and ${project.ticketKey}-2147483648`));
    expect(await links()).toHaveLength(1);
  });

  it.each([1, 2])('does not erase completed checks on a stale or repeated synchronize at minute %i', async (minute) => {
    const { project, payload, checks, links } = await setup();
    await syncPullRequest(project, payload('synchronize', 2));
    await checks();
    await syncPullRequest(project, payload('synchronize', minute));
    expect((await links())[0].checksState).toBe('success');
    await syncPullRequest(project, payload('synchronize', 3));
    expect((await links())[0].checksState).toBe('pending');
  });

  it('ignores delayed checks from the previous head after a push', async () => {
    const { project, payload, checks, links } = await setup();
    const opened = payload('opened', 1);
    opened.pull_request.head.sha = 'abc';
    await syncPullRequest(project, opened);
    await checks();
    const pushed = payload('synchronize', 2);
    pushed.pull_request.head.sha = 'def';
    await syncPullRequest(project, pushed);
    await checks(); // Old successful build for abc arrives late.
    expect((await links())[0].checksState).toBe('pending');
    await syncCheckRun(project, {
      action: 'completed', repository: opened.repository,
      check_run: { head_sha: 'def', status: 'completed', conclusion: 'failure', pull_requests: [{ number: 42 }] },
    });
    expect((await links())[0].checksState).toBe('failure');
  });

  it('prefers explicit check-run PR numbers over a shared branch name', async () => {
    const { project, payload, checks, links, issue } = await setup();
    await syncPullRequest(project, payload('opened', 1));
    await syncPullRequest(project, payload('opened', 1, issue.key, 43));
    await checks();
    const rows = await links();
    expect(rows.find((r) => r.number === 42)?.checksState).toBe('success');
    expect(rows.find((r) => r.number === 43)?.checksState).toBeNull();
  });

  it.each([null, 'other/repo'])('drops a queued delivery after switching the connected repo to %s', async (repo) => {
    const { project, payload, enqueue, links } = await setup();
    const run = await enqueue(payload('opened', 1));
    await db.update(projects).set({
      githubRepo: repo, githubWebhookId: repo ? 'other' : null, githubWebhookSecret: repo ? 'new' : null,
    }).where(eq(projects.id, project.id));
    await run();
    expect(await links()).toHaveLength(0);
    const [row] = await db.select().from(vcsWebhookDeliveries).where(eq(vcsWebhookDeliveries.projectId, project.id));
    expect(row.processedAt).not.toBeNull();
  });

  it('keeps accepting repository renames on the same GitHub hook', async () => {
    const { payload, enqueue, links } = await setup();
    const opened = payload('opened', 1);
    opened.repository.full_name = 'org/renamed';
    await (await enqueue(opened))();
    expect((await links())[0].repo).toBe('org/renamed');
  });
}
