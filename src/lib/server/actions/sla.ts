// SLA policy (admin) and the time-in-status history (read). The policy only
// applies to new issues and priority changes (issue service) until an admin
// applies it to open issues here.

import { m } from '@/lib/i18n';
import { eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { projects } from '@/db/schema';
import { projectAction } from '@/lib/action-auth';
import { commitWithEvents } from '@/lib/events';
import { normalizeSlaPolicy, type SlaPolicy, type TimeInState } from '@/lib/sla';
import { readTimeInStatus } from '@/lib/time-in-status';
import { applyPolicyToOpenIssues } from '@/lib/sla-server';
import { fail, refreshesData, type ActionResult } from '@/lib/server/action-kit';

export const updateSlaPolicy = projectAction('admin', async (input: {
  projectId: string;
  policy: SlaPolicy;
}, { userId }): Promise<ActionResult<{ policy: SlaPolicy }>> => {
  const policy = normalizeSlaPolicy(input.policy);
  if (!policy) return fail(m.projects_err_sla_policy());

  await commitWithEvents(
    [db.update(projects).set({ slaPolicy: policy, updatedAt: new Date() }).where(eq(projects.id, input.projectId))],
    [
      {
        projectId: input.projectId,
        ticketId: null,
        actorId: userId,
        type: 'project.sla_policy_updated',
        data: { summary: 'updated the SLA policy', policy },
      },
    ],
  );
  refreshesData();
  return { ok: true, policy };
});

/** Apply the saved policy to the project's open issues (see applyPolicyToOpenIssues). */
export const applySlaPolicyToOpenIssues = projectAction('admin', async (input: {
  projectId: string;
}, { userId }): Promise<ActionResult<{ updated: number }>> => {
  const { projectId } = input;

  // Writes its project.sla_policy_applied line in the same statement.
  const updated = await applyPolicyToOpenIssues(projectId, userId);
  if (updated === null) return fail(m.projects_err_project_not_found());
  refreshesData();
  return { ok: true, updated };
});

/** Time spent in each workflow state, from the issue's activity history. */
export const getTimeInStatus = projectAction('read', async (input: {
  projectId: string;
  issueId: string;
}): Promise<ActionResult<{ states: TimeInState[] }>> => {
  if (typeof input.issueId !== 'string' || !input.issueId) return fail(m.projects_err_issue_not_found());
  const states = await readTimeInStatus(input.projectId, input.issueId);
  return states ? { ok: true, states } : fail(m.projects_err_issue_not_found());
});
