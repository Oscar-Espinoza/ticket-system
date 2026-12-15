// GitHub integration actions: repo connection + webhook (admin), branch name /
// branch creation (write), linked PRs and the viewer's GitHub status (read).
//
// Every action authorizes with authorizeProjectAction first and scopes every
// read/write by project id. GitHub calls use the ACTING user's own token
// (getGitHubToken via userOctokit) — the token never leaves the server.

import { m } from '@/lib/i18n';
import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { hasPgCode } from '@/lib/db-errors';
import { MINUTE_MS } from '@/lib/time';
import { projects, tickets, users, workflowStates } from '@/db/schema';
import { authorizeProjectAction } from '@/lib/action-auth';
import { PR_EVENT } from '@/lib/event-names';
import { commitWithEvents } from '@/lib/events';
import { getTicketById, lockLiveIssue } from '@/lib/tickets';
import {
  describeGithubError,
  githubMessage,
  githubStatus,
  splitRepo,
  userOctokit,
} from '@/lib/github/client';
import { branchNameFor, branchPrefix, isValidBranchName } from '@/lib/github/branch';
import { createRepoWebhook, deleteRepoWebhook, webhookUrl } from '@/lib/github/webhooks';
import { fail, refreshesData, type Fail } from '@/lib/server/action-kit';
import { newSecret } from '@/lib/server/secrets';
import { AUTOMATION_OFF } from '@/lib/vcs/automation-state';
import { isUnreachableUrl, unreachableWebhookWarning } from '@/lib/vcs/webhook-url';
import { branchUrl } from '@/lib/vcs/providers';

async function loadProjectGithub(projectId: string) {
  const [project] = await db
    .select({
      repo: projects.githubRepo,
      webhookId: projects.githubWebhookId,
    })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  return project ?? null;
}

export type GithubViewer = {
  ok: true;
  repo: string | null;
  /** The viewer has a usable GitHub token. */
  connected: boolean;
  login: string | null;
};

export async function getGithubViewer(projectId: string): Promise<GithubViewer | Fail> {
  const authz = await authorizeProjectAction(projectId, 'read');
  if (!authz.ok) return authz;
  const [project, octokit] = await Promise.all([
    loadProjectGithub(projectId),
    userOctokit(authz.userId),
  ]);
  const repo = project?.repo ?? null;
  if (!octokit) return { ok: true, repo, connected: false, login: null };
  try {
    const { data } = await octokit.rest.users.getAuthenticated();
    return { ok: true, repo, connected: true, login: data.login };
  } catch (err) {
    // Revoked token → "not connected"; GitHub down → still let them try.
    const revoked = githubStatus(err) === 401;
    if (!revoked) console.error('[github] getAuthenticated failed', githubMessage(err));
    return { ok: true, repo, connected: !revoked, login: null };
  }
}

/** Remember the issue's branch name the first time it's copied (first writer wins). */
export async function saveBranchName(input: {
  projectId: string;
  ticketId: string;
  name: string;
}): Promise<{ ok: true; branch: string } | Fail> {
  const authz = await authorizeProjectAction(input.projectId, 'write');
  if (!authz.ok) return authz;
  if (!isValidBranchName(input.name)) return fail(m.settings_err_branch_name());
  if (typeof input.ticketId !== 'string' || !input.ticketId) return fail(m.settings_err_issue_not_found());

  const choice = await chooseBranch(input.projectId, input.ticketId, input.name, 'copy');
  if (!choice.ok) return choice;
  refreshesData();
  return { ok: true, branch: choice.branch };
}

// Copy saves the name immediately. Creation holds an expiring lease, never a
// database transaction across an HTTP call. A failed or abandoned request
// must not publish a name that GitHub may have rejected.
async function chooseBranch(
  projectId: string, ticketId: string, name: string, action: 'copy' | 'create',
): Promise<{ ok: true; branch: string; lease: Date | null } | Fail> {
  const live = and(eq(tickets.id, ticketId), eq(tickets.projectId, projectId), isNull(tickets.deletedAt));
  const now = new Date();
  const lease = action === 'create' ? new Date(+now + 5 * MINUTE_MS) : null;
  const [claimed] = await db.update(tickets)
    .set({ githubBranch: lease ? null : name, githubBranchLeaseUntil: lease })
    .where(and(live, isNull(tickets.githubBranch),
      or(isNull(tickets.githubBranchLeaseUntil), lte(tickets.githubBranchLeaseUntil, now))))
    .returning({ id: tickets.id });
  if (claimed) return { ok: true, branch: name, lease };
  const [winner] = await db.select({ branch: tickets.githubBranch }).from(tickets).where(live);
  if (!winner) return fail(m.settings_err_issue_not_found());
  if (!winner.branch) return fail(m.settings_err_branch_busy());
  return { ok: true, branch: winner.branch, lease: null };
}

export type CreateBranchResult =
  | { ok: true; branch: string; url: string; existed: boolean }
  | Fail;

export async function createBranch(input: {
  projectId: string;
  ticketId: string;
}): Promise<CreateBranchResult> {
  const authz = await authorizeProjectAction(input.projectId, 'write');
  if (!authz.ok) return authz;

  const [project, issue, octokit] = await Promise.all([
    loadProjectGithub(input.projectId),
    getTicketById(input.projectId, input.ticketId),
    userOctokit(authz.userId),
  ]);
  if (!issue || issue.deletedAt) return fail(m.settings_err_issue_not_found());
  const target = project?.repo ? splitRepo(project.repo) : null;
  if (!project?.repo || !target) {
    return fail(m.settings_err_connect_repo_settings());
  }
  if (!octokit) return fail(m.settings_err_connect_account_settings());

  let lease: Date | null = null;
  try {
    let branch = issue.githubBranch;
    if (!branch) {
      const [{ data: me }, [viewer]] = await Promise.all([
        octokit.rest.users.getAuthenticated(),
        db.select({ name: users.name }).from(users).where(eq(users.id, authz.userId)).limit(1),
      ]);
      branch = branchNameFor(branchPrefix(me.login, viewer?.name), issue.key, issue.title);
    }

    const { data: repo } = await octokit.rest.repos.get(target);
    let sha: string;
    try {
      const { data: ref } = await octokit.rest.git.getRef({
        ...target,
        ref: `heads/${repo.default_branch}`,
      });
      sha = ref.object.sha;
    } catch (err) {
      if (githubStatus(err) === 409 || githubStatus(err) === 404) {
        return fail(m.settings_err_no_commits({ repo: project.repo, branch: repo.default_branch }));
      }
      throw err;
    }

    const choice = await chooseBranch(input.projectId, issue.id, branch, 'create');
    if (!choice.ok) return choice;
    branch = choice.branch;
    lease = choice.lease;
    let existed = false;
    try {
      await octokit.rest.git.createRef({ ...target, ref: `refs/heads/${branch}`, sha });
    } catch (err) {
      if (githubStatus(err) !== 422 || !/already exists/i.test(githubMessage(err))) throw err;
      existed = true;
    }

    // A move while the GitHub request was in flight must not record
    // an activity in the old project against a now-unrelated issue.
    const confirm = lease ? db.execute(sql`
      with saved as (
        update ${tickets} set github_branch = ${branch}, github_branch_lease_until = null
        where id = ${issue.id} and project_id = ${input.projectId} and deleted_at is null
          and github_branch is null and github_branch_lease_until = ${lease.toISOString()}::timestamp
        returning id
      )
      select 1 / case when count(*) = 1 then 1 else 0 end from saved
    `) : lockLiveIssue(input.projectId, issue.id);
    await commitWithEvents(
      [confirm],
      existed
        ? []
        : [
            {
              projectId: input.projectId,
              ticketId: issue.id,
              actorId: authz.userId,
              type: PR_EVENT.branchCreated,
              data: {
                key: issue.key,
                title: issue.title,
                summary: `created branch ${branch}`,
                branch,
                repo: project.repo,
              },
            },
          ],
    );
    lease = null;
    refreshesData();
    return {
      ok: true,
      branch,
      existed,
      url: branchUrl('github', `https://github.com/${project.repo}`, branch),
    };
  } catch (err) {
    if (hasPgCode(err, '22012')) return fail(m.settings_err_issue_not_found());
    console.error('[github] createBranch failed', githubMessage(err));
    return fail(describeGithubError(err, project.repo));
  } finally {
    if (lease) {
      // Only release our own lease, including when the ticket moved or was
      // trashed during createRef. A later writer might already hold a new one.
      await db.update(tickets).set({ githubBranchLeaseUntil: null })
        .where(and(eq(tickets.id, issue.id), eq(tickets.githubBranchLeaseUntil, lease)))
        .catch((err) => console.error('[github] branch lease release failed', err));
    }
  }
}

export interface GithubRepoOption {
  fullName: string;
  private: boolean;
  /** The viewer can add webhooks. */
  admin: boolean;
  pushedAt: string | null;
}

export async function listGithubRepos(
  projectId: string,
): Promise<{ ok: true; repos: GithubRepoOption[] } | Fail> {
  const authz = await authorizeProjectAction(projectId, 'admin');
  if (!authz.ok) return authz;
  const octokit = await userOctokit(authz.userId);
  if (!octokit) return fail(m.settings_err_connect_github_first());
  try {
    const { data } = await octokit.rest.repos.listForAuthenticatedUser({
      per_page: 100,
      sort: 'pushed',
      affiliation: 'owner,collaborator,organization_member',
    });
    return {
      ok: true,
      repos: data
        .filter((repo) => !repo.archived)
        .map((repo) => ({
          fullName: repo.full_name,
          private: repo.private,
          admin: !!repo.permissions?.admin,
          pushedAt: repo.pushed_at ?? null,
        })),
    };
  } catch (err) {
    return fail(describeGithubError(err));
  }
}

export type ConnectResult =
  | { ok: true; repo: string; webhook: 'registered' | 'unreachable' | 'failed'; warning?: string }
  | Fail;

/** Register (or re-register) the project's webhook with the caller's token. */
async function registerFor(
  projectId: string,
  repo: string,
  previousHookId: string | null,
  octokit: NonNullable<Awaited<ReturnType<typeof userOctokit>>>,
): Promise<Omit<Extract<ConnectResult, { ok: true }>, 'ok' | 'repo'>> {
  if (previousHookId) await deleteRepoWebhook(octokit, repo, previousHookId);
  const setHook = (githubWebhookId: string | null, githubWebhookSecret: string | null) =>
    db
      .update(projects)
      .set({ githubWebhookId, githubWebhookSecret, updatedAt: new Date() })
      .where(eq(projects.id, projectId));

  const url = webhookUrl();
  if (isUnreachableUrl(url)) {
    await setHook(null, null);
    return {
      webhook: 'unreachable',
      warning: unreachableWebhookWarning('github', url),
    };
  }
  // Secret first: GitHub's immediate `ping` must already verify.
  const secret = newSecret();
  await setHook(null, secret);
  try {
    const hookId = await createRepoWebhook(octokit, repo, secret);
    await setHook(hookId, secret);
    return { webhook: 'registered' };
  } catch (err) {
    console.error('[github] createWebhook failed', githubMessage(err));
    await setHook(null, null);
    const status = githubStatus(err);
    return {
      webhook: 'failed',
      warning:
        status === 403 || status === 404
          ? m.settings_err_webhook_admin({ repo })
          : m.settings_err_register_webhook_reason({ reason: githubMessage(err) }),
    };
  }
}

export async function connectRepository(input: {
  projectId: string;
  repo: string;
}): Promise<ConnectResult> {
  const authz = await authorizeProjectAction(input.projectId, 'admin');
  if (!authz.ok) return authz;
  const repoName = typeof input.repo === 'string' ? input.repo.trim() : '';
  const target = splitRepo(repoName);
  if (!target) return fail(m.settings_err_owner_name());

  const [project, octokit] = await Promise.all([
    loadProjectGithub(input.projectId),
    userOctokit(authz.userId),
  ]);
  if (!project) return fail(m.settings_err_project_not_found());
  if (!octokit) return fail(m.settings_err_connect_github_first());

  let fullName: string;
  try {
    const { data } = await octokit.rest.repos.get(target);
    fullName = data.full_name; // canonical casing
  } catch (err) {
    return fail(describeGithubError(err, repoName));
  }

  // Switching repos: drop the old hook first (best effort, with this user's token).
  if (project.repo && project.webhookId && project.repo.toLowerCase() !== fullName.toLowerCase()) {
    await deleteRepoWebhook(octokit, project.repo, project.webhookId);
  }
  await db
    .update(projects)
    .set({
      githubRepo: fullName,
      githubConnectedById: authz.userId,
      githubWebhookId: null,
      githubWebhookSecret: null,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, input.projectId));

  const sameRepoHook =
    project.repo?.toLowerCase() === fullName.toLowerCase() ? project.webhookId : null;
  const webhook = await registerFor(input.projectId, fullName, sameRepoHook, octokit);
  refreshesData();
  return { ok: true, repo: fullName, ...webhook };
}

export async function registerWebhook(projectId: string): Promise<ConnectResult> {
  const authz = await authorizeProjectAction(projectId, 'admin');
  if (!authz.ok) return authz;
  const [project, octokit] = await Promise.all([
    loadProjectGithub(projectId),
    userOctokit(authz.userId),
  ]);
  if (!project?.repo) return fail(m.settings_err_connect_repo_first());
  if (!octokit) return fail(m.settings_err_connect_github_first());
  const webhook = await registerFor(projectId, project.repo, project.webhookId, octokit);
  refreshesData();
  return { ok: true, repo: project.repo, ...webhook };
}

export async function disconnectRepository(
  projectId: string,
): Promise<{ ok: true; warning?: string } | Fail> {
  const authz = await authorizeProjectAction(projectId, 'admin');
  if (!authz.ok) return authz;
  const project = await loadProjectGithub(projectId);
  if (!project?.repo) return { ok: true };

  let warning: string | undefined;
  if (project.webhookId) {
    const octokit = await userOctokit(authz.userId);
    const removed = octokit ? await deleteRepoWebhook(octokit, project.repo, project.webhookId) : false;
    if (!removed) {
      warning = m.settings_err_remove_webhook_settings({ repo: project.repo });
    }
  }
  // Clearing the secret is what actually cuts the link: deliveries from a
  // leftover hook fail verification.
  await db
    .update(projects)
    .set({
      githubRepo: null,
      githubWebhookId: null,
      githubWebhookSecret: null,
      githubConnectedById: null,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, projectId));
  refreshesData();
  return { ok: true, warning };
}

/** `null` = default state, AUTOMATION_OFF = no action, else a state id of this project. */
export async function updateGithubAutomation(input: {
  projectId: string;
  prOpenStateId: string | null;
  prMergeStateId: string | null;
}): Promise<{ ok: true } | Fail> {
  const authz = await authorizeProjectAction(input.projectId, 'admin');
  if (!authz.ok) return authz;

  const settings = [input.prOpenStateId, input.prMergeStateId];
  if (!settings.every((value) => value === null || typeof value === 'string')) {
    return fail(m.settings_err_invalid_state());
  }
  for (const id of settings) {
    if (id === null || id === AUTOMATION_OFF) continue;
    const [state] = await db
      .select({ id: workflowStates.id })
      .from(workflowStates)
      .where(and(eq(workflowStates.id, id), eq(workflowStates.projectId, input.projectId)))
      .limit(1);
    if (!state) return fail(m.settings_err_state_gone());
  }

  await db
    .update(projects)
    .set({
      githubPrOpenStateId: input.prOpenStateId,
      githubPrMergeStateId: input.prMergeStateId,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, input.projectId));
  refreshesData();
  return { ok: true };
}

