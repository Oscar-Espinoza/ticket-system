// Provider-neutral pull request automation, shared by the GitHub, GitLab and
// Bitbucket webhooks: links PRs / MRs to the issues they reference (branch
// name, title, magic words), records them in github_pull_request (with
// `provider`), emits the github.* events and moves issue state.
//
// Callers have already verified the delivery against ONE project's secret, so
// everything here is scoped to `project.id` and its own issue key. State
// changes go through the issue service as the system actor, so activity,
// notifications, Slack and outgoing webhooks all see them.
//
// Event types stay `github.*` for every provider (see PR_EVENT); `data.provider`
// tells them apart and `data.actorName` names the integration in the activity line.

import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';

import { db } from '@/lib/db';
import { hasPgCode } from '@/lib/db-errors';
import { activities, githubPullRequests, tickets } from '@/db/schema';
import { projectStatesQuery } from '@/lib/workflow-server';
import { ISSUE_EVENT, PR_EVENT } from '@/lib/event-names';
import { insertEventIf, publishWrittenEvents, toStored, type IssueEventInput } from '@/lib/events';
import { SYSTEM_ACTOR, updateIssueFields } from '@/lib/issue-service';
import type { IssueRow, WorkflowState } from '@/lib/issue-model';
import { issueQueries, queryIssues, toIssueRow } from '@/lib/tickets';
import {
  defaultPrMergeState,
  defaultPrOpenState,
  resolveAutomationState,
  shouldAdvance,
} from '@/lib/vcs/automation-state';
import type { VcsProject } from '@/lib/vcs/project';
import { classifyPullRequest, closingNumbers } from '@/lib/vcs/references';
import {
  prNoun,
  prNumberLabel,
  VCS_PROVIDER_LABEL,
  type ChecksState,
  type ReviewDecision,
  type VcsProvider,
} from '@/lib/vcs/providers';

export interface VcsPullRequest {
  provider: VcsProvider;
  repo: string;
  number: number;
  title: string;
  body: string | null;
  url: string;
  state: 'open' | 'closed' | 'merged';
  draft: boolean;
  branch: string | null;
  headSha?: string;
  /** null = unknown in this delivery (keeps the stored author). */
  author: string | null;
  mergedAt: Date | null;
  /**
   * The provider's "last updated" time of this snapshot; null = the payload
   * has none. A snapshot older than the stored one is not applied.
   */
  updatedAt: Date | null;
  /** null = not in this delivery (keeps the stored decision). */
  reviewDecision?: ReviewDecision | null;
  /**
   * The delivery is an explicit reopen (GitHub `reopened`, GitLab `reopen`).
   * Only such a delivery replaces a closed link carrying the same timestamp.
   */
  reopened?: boolean;
  /** New commits restart known checks only when this snapshot advances. */
  resetChecks?: boolean;
}

/** A provider timestamp from a payload; null when missing or unparseable. */
export function providerTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * What the delivery means for automation:
 * - `opened`: opened / reopened / marked ready — linked issues move to the "opened" state.
 * - `updated`: edits, pushes, reviews — only issues linked for the first time move.
 * - `closed`: closed or merged by this delivery — merged moves to the "merged" state.
 */
export type PrTrigger = 'opened' | 'updated' | 'closed';

type MoveCandidate = IssueRow & { version: string };

/** Non-deleted issues of the project by number and/or stored branch name. */
async function findIssues(projectId: string, numbers: number[], branch: string | null): Promise<MoveCandidate[]> {
  const match: SQL[] = [];
  if (numbers.length) match.push(inArray(tickets.ticketNumber, numbers));
  if (branch) match.push(eq(tickets.githubBranch, branch));
  if (!match.length) return [];
  // Take the version with the state used by shouldAdvance. Labels aren't
  // needed here, so only run the row query.
  const [rows] = issueQueries(and(eq(tickets.projectId, projectId), isNull(tickets.deletedAt), or(...match)));
  return (await rows).map((row) => ({ ...toIssueRow(row), version: row.version }));
}

async function moveIssues(
  project: VcsProject,
  issues: MoveCandidate[],
  target: WorkflowState | null,
  states: WorkflowState[],
  opts: {
    /** On edits, only tickets first linked by this delivery may advance. */
    newLinks?: Set<string>;
    eventData?: (issue: IssueRow) => Record<string, unknown> | undefined;
    /** Events about the move, committed with it (e.g. github.commit_closed). */
    extraEvents?: (issue: IssueRow) => IssueEventInput[];
  } = {},
) {
  if (!target || !issues.length) return;
  // A runner can stop after linking, or after moving only some issues.
  // Recover exactly this delivery's progress from the activities committed
  // with each step. Replaying a completed move could undo a manual reopen.
  const delivery = project.delivery;
  const moved = new Set<string>();
  if (delivery?.retry) {
    const progress = await db
      .select({ id: activities.ticketId, type: activities.type })
      .from(activities)
      .where(and(
        eq(activities.projectId, project.id),
        inArray(activities.ticketId, issues.map((issue) => issue.id)),
        inArray(activities.type, [PR_EVENT.prLinked, ISSUE_EVENT.updated]),
        sql`${activities.data}->>'vcsDeliveryId' = ${delivery.id}`,
      ));
    for (const row of progress) {
      if (!row.id) continue;
      if (row.type === ISSUE_EVENT.updated) moved.add(row.id);
      else opts.newLinks?.add(row.id);
    }
  }
  for (const issue of issues) {
    if (moved.has(issue.id) || (opts.newLinks && !opts.newLinks.has(issue.id))) continue;
    if (!shouldAdvance(issue.state, target, states)) continue;
    const extra = opts.extraEvents;
    const result = await updateIssueFields(
      SYSTEM_ACTOR,
      project.id,
      issue.id,
      { stateId: target.id },
      {
        expectedVersions: new Map([[issue.id, issue.version]]),
        eventData: { ...opts.eventData?.(issue), vcsDeliveryId: delivery?.id },
        ...(extra ? { extraEvents: () => extra(issue) } : {}),
      },
    );
    if (!result.ok) {
      // A concurrent write invalidated the plan. A queued webhook must
      // re-evaluate the current PR and issue instead of marking it done.
      const message = `[vcs] could not move ${issue.key}: ${result.error}`;
      if (delivery) throw new Error(message);
      console.error(message);
    }
  }
}

const samePullRequest = (projectId: string, provider: VcsProvider, repo: string) =>
  and(
    eq(githubPullRequests.projectId, projectId),
    eq(githubPullRequests.provider, provider),
    sql`lower(${githubPullRequests.repo}) = lower(${repo})`,
  );

export async function syncPullRequest(project: VcsProject, pr: VcsPullRequest, trigger: PrTrigger) {
  // A concurrent delivery may add links between planning and taking the PR
  // lock. Rebuild the plan once, then let the inbound queue retry contention.
  try {
    await applyPullRequest(project, pr, trigger);
  } catch (err) {
    if (!hasPgCode(err, '22012')) throw err;
    await applyPullRequest(project, pr, trigger);
  }
}

async function applyPullRequest(project: VcsProject, pr: VcsPullRequest, trigger: PrTrigger) {
  const { auto, linkOnly } = classifyPullRequest(
    { branch: pr.branch, title: pr.title, body: pr.body },
    project.ticketKey,
  );

  const [referenced, existing] = await Promise.all([
    findIssues(project.id, [...auto, ...linkOnly], pr.branch),
    db
      .select({ ticketId: githubPullRequests.ticketId })
      .from(githubPullRequests)
      .where(and(samePullRequest(project.id, pr.provider, pr.repo), eq(githubPullRequests.number, pr.number))),
  ]);

  // Once linked, a PR stays linked even if the reference is edited away.
  const missing = [...new Set(existing.map((row) => row.ticketId))].filter(
    (id) => !referenced.some((i) => i.id === id),
  );
  const stillLinked = missing.length
    ? await queryIssues(
        and(eq(tickets.projectId, project.id), isNull(tickets.deletedAt), inArray(tickets.id, missing)),
      )
    : [];
  const linked = [...referenced, ...stillLinked];
  if (!linked.length) return;

  let autoIssues = referenced.filter(
    (issue) => auto.has(issue.number) || (!!pr.branch && issue.githubBranch === pr.branch),
  );

  // Two deliveries for one PR can arrive at once (GitHub sends several events
  // per action). ONE transaction, serialized per PR by an advisory lock: each
  // event is written only if the stored link, read after the lock, does not
  // already show its transition; then the links are updated, and created only
  // for issues with no link to this PR in any letter case (the lookup above
  // and the write agree on lower(repo)). Events commit with the links: a crash
  // in between would otherwise turn the redelivery into a no-op and lose them.
  const now = new Date();
  const thisPr = and(samePullRequest(project.id, pr.provider, pr.repo), eq(githubPullRequests.number, pr.number));
  const linkOf = (ticketId: string, extra?: SQL) =>
    sql`exists (select 1 from ${githubPullRequests} where ${and(thisPr, eq(githubPullRequests.ticketId, ticketId), extra)})`;
  const lock = db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`pr:${project.id}:${pr.provider}:${pr.repo.toLowerCase()}:${pr.number}`}, 0))`,
  );
  // Match the issue service's batch guard (22012 rolls back the plan).
  // Include deleted links in knownIds too, as the lookup did. Hold the
  // actual targets through commit so a project move can't strand their
  // links and activity in the source project.
  const linkedIds = linked.map((issue) => issue.id);
  const knownIds = [...referenced.map((issue) => issue.id), ...missing];
  const guard = db.execute(sql`
    select 1 / (case when exists (
      select 1 from ${githubPullRequests} where ${thisPr}
      and not ${inArray(githubPullRequests.ticketId, knownIds)}
    ) or (select count(*) from (
      select ${tickets.id} from ${tickets}
      where ${inArray(tickets.id, linkedIds)} and ${tickets.projectId} = ${project.id}
        and ${tickets.deletedAt} is null
      order by ${tickets.id} for share
    ) held) <> ${linkedIds.length} then 0 else 1 end)
  `);
  const title = pr.title.slice(0, 500);
  // Deliveries are retried (vcs/inbound.ts), so an older snapshot can arrive
  // after a newer one. A link moves only forward: never away from `merged`
  // (terminal on every provider), and never to a snapshot older than the
  // stored one when both carry the provider's timestamp. A stale snapshot
  // writes no event and moves no issue either. Provider times have one-second
  // resolution, so a close and an older open can carry the same time: on a
  // tie, an open snapshot replaces a closed link only when the delivery is the
  // reopen itself (a reopen is always later than the close it undoes).
  const providerAt = pr.updatedAt?.toISOString() ?? null;
  const mergedAt = pr.mergedAt?.toISOString() ?? null;
  const stale = sql`(
    (${githubPullRequests.state} = 'merged' and ${pr.state}::text <> 'merged')
    or (${githubPullRequests.providerUpdatedAt} is not null and ${providerAt}::timestamp is not null
        and ${githubPullRequests.providerUpdatedAt} > ${providerAt}::timestamp)
    or (${githubPullRequests.state} = 'closed' and ${pr.state}::text = 'open' and not ${!!pr.reopened}::boolean
        and ${githubPullRequests.providerUpdatedAt} = ${providerAt}::timestamp)
  )`;
  // A PR has one snapshot across all its links. Even an issue mentioned
  // only in the old payload must not acquire a stale link or activity.
  const fresh = sql`not exists (select 1 from ${githubPullRequests} where ${thisPr} and ${stale})`;
  // A payload may be the first one we see for a new commit even when
  // it is an edit. If either SHA is missing, fall back to synchronize time.
  const newHead = sql`case
    when ${pr.headSha ?? null}::text is not null and ${githubPullRequests.headSha} is not null
      then ${githubPullRequests.headSha} <> ${pr.headSha ?? null}::text
    else ${!!pr.resetChecks}::boolean and (
      ${providerAt}::timestamp is null or ${githubPullRequests.providerUpdatedAt} is null
      or ${githubPullRequests.providerUpdatedAt} < ${providerAt}::timestamp)
    end`;
  // Remember the delivery that owns the state transition, independently
  // of later title edits or pushes. A draft or a different PR state cancels
  // an unfinished open move. A first link can also trigger a move on edit.
  const canMove = (pr.state === 'open' && !pr.draft) || (pr.state === 'merged' && trigger === 'closed');
  const deliveryId = project.delivery?.id ?? null;
  const moveDelivery = canMove && trigger !== 'updated'
    ? deliveryId
    : sql`case when ${githubPullRequests.state} = ${pr.state} and not ${pr.draft}::boolean
        then ${githubPullRequests.moveDeliveryId} else null end`;
  const update = db
    .update(githubPullRequests)
    .set({
      provider: pr.provider,
      title,
      url: pr.url,
      state: pr.state,
      draft: pr.draft,
      branch: pr.branch,
      headSha: pr.headSha,
      moveDeliveryId: moveDelivery,
      checksState: pr.headSha || pr.resetChecks
        ? sql`case when ${githubPullRequests.checksState} is not null and (${newHead})
            then 'pending' else ${githubPullRequests.checksState} end`
        : undefined,
      authorLogin: sql`coalesce(${pr.author}, ${githubPullRequests.authorLogin})`,
      reviewDecision: sql`coalesce(${pr.reviewDecision ?? null}, ${githubPullRequests.reviewDecision})`,
      // A merged link keeps its first merge time (Bitbucket sends none of its own).
      mergedAt: sql`case when ${githubPullRequests.state} = 'merged'
        then coalesce(${githubPullRequests.mergedAt}, ${mergedAt}::timestamp) else ${mergedAt}::timestamp end`,
      providerUpdatedAt: sql`coalesce(${providerAt}::timestamp, ${githubPullRequests.providerUpdatedAt})`,
      updatedAt: now,
    })
    .where(and(thisPr, inArray(githubPullRequests.ticketId, linkedIds), fresh))
    .returning({ ticketId: githubPullRequests.ticketId });
  const inserts = linked.map(
    (issue) => db.execute(sql`
      insert into ${githubPullRequests}
        (id, project_id, ticket_id, provider, repo, number, title, url, state, draft, branch, head_sha, move_delivery_id,
         author_login, review_decision, merged_at, provider_updated_at, created_at, updated_at)
      select ${crypto.randomUUID()}, ${project.id}, ${issue.id}, ${pr.provider}, ${pr.repo}, ${pr.number}::int,
        ${title}, ${pr.url}, ${pr.state}, ${pr.draft}::boolean, ${pr.branch}, ${pr.headSha ?? null},
        ${canMove ? deliveryId : null}, ${pr.author},
        ${pr.reviewDecision ?? null}, ${mergedAt}::timestamp, ${providerAt}::timestamp,
        ${now.toISOString()}::timestamp, ${now.toISOString()}::timestamp
      where ${fresh} and not ${linkOf(issue.id)}
      on conflict do nothing
      returning ticket_id
    `),
  );

  const label = `${prNoun(pr.provider)} ${prNumberLabel(pr.provider, pr.number)}`;
  const planned: { event: IssueEventInput; when: SQL }[] = [];
  const base = { provider: pr.provider, number: pr.number, url: pr.url, repo: pr.repo, title: pr.title };
  for (const issue of linked) {
    const common = { projectId: project.id, ticketId: issue.id, actorId: null };
    const about = {
      key: issue.key,
      title: issue.title,
      provider: pr.provider,
      actorName: VCS_PROVIDER_LABEL[pr.provider],
      pullRequest: base,
    };
    planned.push({
      event: {
        ...common, type: PR_EVENT.prLinked,
        data: { ...about, summary: `linked ${label}`, vcsDeliveryId: project.delivery?.id },
      },
      when: sql`not ${linkOf(issue.id)}`,
    });
    if (pr.state === 'merged') {
      planned.push({
        event: { ...common, type: PR_EVENT.prMerged, data: { ...about, summary: `merged ${label}` } },
        when: sql`not ${linkOf(issue.id, eq(githubPullRequests.state, 'merged'))}`,
      });
    } else if (pr.state === 'closed') {
      planned.push({
        event: { ...common, type: PR_EVENT.prClosed, data: { ...about, summary: `closed ${label} without merging` } },
        when: sql`not ${linkOf(issue.id, eq(githubPullRequests.state, 'closed'))}`,
      });
    }
  }
  const stored = toStored(planned.map((p) => p.event));
  const results = await db.batch([
    lock,
    guard,
    ...stored.map((event, i) => insertEventIf(event, sql`${fresh} and ${planned[i].when}`)),
    update,
    ...inserts,
  ]);
  // The links THIS delivery wrote (updated or created). Both drivers return
  // each statement's result: rows for a builder's returning(), { rows } for a
  // raw statement (db.ts).
  const updatedRows = results[2 + stored.length] as { ticketId: string }[];
  const insertedRows = results.slice(3 + stored.length) as unknown as { rows: { ticket_id: string }[] }[];
  const linkedNow = new Set(insertedRows.flatMap((result) => result.rows.map((row) => row.ticket_id)));
  const wroteLink = new Set([...updatedRows.map((row) => row.ticketId), ...linkedNow]);
  const written = await publishWrittenEvents(stored);
  const wrote = (type: string) => new Set(written.filter((e) => e.type === type).map((e) => e.ticketId));
  const mergedNow = wrote(PR_EVENT.prMerged);

  // A stale snapshot cannot create a move. A retry may finish the one its
  // original transaction recorded, even when metadata has advanced since.
  // moveIssues also checks committed activity to preserve manual reopens.
  if (project.delivery?.retry && canMove) {
    const pending = await db.select({ id: githubPullRequests.ticketId }).from(githubPullRequests)
      .where(and(thisPr, eq(githubPullRequests.moveDeliveryId, project.delivery.id),
        eq(githubPullRequests.state, pr.state),
        pr.state === 'open' ? eq(githubPullRequests.draft, false) : undefined));
    for (const { id } of pending) wroteLink.add(id);
  }
  autoIssues = autoIssues.filter((issue) => wroteLink.has(issue.id));
  if (!autoIssues.length) return;
  const states = await projectStatesQuery(project.id);
  if (pr.state === 'merged') {
    // Only on the merge itself: a later edit of a merged PR must not re-close
    // an issue someone reopened by hand.
    if (trigger !== 'closed') return;
    const target = resolveAutomationState(project.prMergeStateId, states, defaultPrMergeState);
    // Subscribers were just notified "merged PR #N" (github.pr_merged above);
    // viaPullRequest tells the notification dispatcher not to send a second
    // "marked it Done" for the move. Only for merges announced in THIS
    // delivery — a redelivery that re-closes a reopened issue still notifies.
    const via = { provider: pr.provider, number: pr.number, url: pr.url, repo: pr.repo };
    await moveIssues(project, autoIssues, target, states, {
      eventData: (issue) => (mergedNow.has(issue.id) ? { viaPullRequest: via } : undefined),
    });
  } else if (pr.state === 'open' && !pr.draft) {
    // Edits / pushes only move issues this delivery linked for the first time —
    // otherwise every push would undo a manual move back to In Progress.
    const target = resolveAutomationState(project.prOpenStateId, states, defaultPrOpenState);
    await moveIssues(project, autoIssues, target, states, { newLinks: trigger === 'opened' ? undefined : linkedNow });
  }
}

export interface PushedCommit {
  id: string;
  message: string;
  url: string;
}

/**
 * Commits that landed on the default branch close the issues they reference
 * with closing words. The caller checks the branch.
 */
export async function syncClosingCommits(
  project: VcsProject,
  input: { provider: VcsProvider; repo: string; commits: PushedCommit[] },
) {
  const closedBy = new Map<number, PushedCommit>();
  for (const commit of input.commits) {
    for (const number of closingNumbers(commit.message, project.ticketKey)) {
      if (!closedBy.has(number)) closedBy.set(number, commit);
    }
  }
  if (!closedBy.size) return;

  const [issues, states] = await Promise.all([
    findIssues(project.id, [...closedBy.keys()], null),
    projectStatesQuery(project.id),
  ]);
  const target = resolveAutomationState(project.prMergeStateId, states, defaultPrMergeState);
  if (!target) return;

  const moved = issues.filter((issue) => shouldAdvance(issue.state, target, states));
  if (!moved.length) return;
  // The "closed by commit" line commits with the state change it explains.
  await moveIssues(project, moved, target, states, {
    extraEvents: (issue) => {
      const commit = closedBy.get(issue.number)!;
      return [
        {
          projectId: project.id,
          ticketId: issue.id,
          actorId: null,
          type: PR_EVENT.commitClosed,
          data: {
            key: issue.key,
            title: issue.title,
            summary: `closed by commit ${commit.id.slice(0, 7)}`,
            provider: input.provider,
            actorName: VCS_PROVIDER_LABEL[input.provider],
            commit: { sha: commit.id, url: commit.url },
            repo: input.repo,
          },
        },
      ];
    },
  });
}

/**
 * Review / CI state of linked PRs, matched by number and/or head branch. No
 * activity: these flip often and the pull request section shows them.
 * `openOnly` keeps a branch match from touching old merged PRs of the branch.
 */
export async function updatePullRequestStatus(
  projectId: string,
  match: {
    provider: VcsProvider;
    repo: string;
    numbers?: number[];
    branches?: string[];
    openOnly?: boolean;
    headSha?: string;
  },
  set: { reviewDecision?: ReviewDecision | null; checksState?: ChecksState | null },
): Promise<void> {
  const which: SQL[] = [];
  if (match.numbers?.length) which.push(inArray(githubPullRequests.number, match.numbers));
  if (match.branches?.length) which.push(inArray(githubPullRequests.branch, match.branches));
  if (!which.length || (set.reviewDecision === undefined && set.checksState === undefined)) return;
  await db
    .update(githubPullRequests)
    .set({ ...set, updatedAt: new Date() })
    .where(
      and(
        samePullRequest(projectId, match.provider, match.repo),
        or(...which),
        match.openOnly ? eq(githubPullRequests.state, 'open') : undefined,
        match.headSha ? or(isNull(githubPullRequests.headSha), eq(githubPullRequests.headSha, match.headSha)) : undefined,
      ),
    );
}

/** Rows of this PR that already have a CI state (so a new push can reset it to pending). */
export async function resetChecks(
  projectId: string,
  match: { provider: VcsProvider; repo: string; number: number },
): Promise<void> {
  await db
    .update(githubPullRequests)
    .set({ checksState: 'pending' })
    .where(
      and(
        samePullRequest(projectId, match.provider, match.repo),
        eq(githubPullRequests.number, match.number),
        sql`${githubPullRequests.checksState} is not null`,
      ),
    );
}
