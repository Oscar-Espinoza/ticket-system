// Triage actions (write level): accept, decline, mark duplicate. Each checks
// the issue belongs to the project AND is still in a triage state, so a stale
// click (someone else already triaged it) is an error instead of a silent move.
// State changes go through the issue service; the extra triage events carry a
// `summary` for the activity timeline and notifications.

import { asc, eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { labels, projectMembers, users } from '@/db/schema';
import { projectStatesQuery } from '@/lib/workflow-server';
import { projectAction } from '@/lib/action-auth';
import { updateIssueFields } from '@/lib/issue-service';
import type { IssuePatch, IssueRow, Priority } from '@/lib/issue-model';
import { isPriority } from '@/lib/issue-model';
import { stripMentions } from '@/lib/mentions';
import { fail, refreshesData, refuse, type ActionResult } from '@/lib/server/action-kit';
import { createIssueRelation } from '@/lib/relations';
import { findSimilarIssues } from '@/lib/similarity';
import { getTicketById } from '@/lib/tickets';
import {
  TRIAGE_REASON_MAX,
  acceptStates,
  declineState,
  suggestTriage,
  type TriageSuggestions,
} from '@/lib/triage';
import { m } from '@/lib/i18n';

export type TriageActionResult = ActionResult<{ warning?: string }>;

/** The issue, if it's in this project, active, and still in triage. */
async function triageIssue(projectId: string, id: unknown): Promise<IssueRow> {
  const issue = typeof id === 'string' && id ? await getTicketById(projectId, id) : null;
  if (!issue || issue.deletedAt) return refuse(m.issues_err_issue_not_found());
  return issue.state.type === 'triage' ? issue : refuse(m.issues_err_not_in_triage({ key: issue.key }));
}

export const acceptTriageIssue = projectAction('write', async (input: {
  projectId: string;
  id: string;
  stateId: string;
  priority?: Priority;
  assigneeId?: string | null;
}, { userId }): Promise<TriageActionResult> => {
  const issue = await triageIssue(input.projectId, input.id);

  const states = await projectStatesQuery(input.projectId);
  if (!acceptStates(states).some((s) => s.id === input.stateId)) {
    return fail(m.issues_err_pick_state());
  }
  const patch: IssuePatch = { stateId: input.stateId };
  if (input.priority !== undefined) {
    if (!isPriority(input.priority)) return fail(m.issues_err_invalid_priority());
    patch.priority = input.priority;
  }
  // Membership of the assignee is validated by the issue service.
  if (input.assigneeId !== undefined) patch.assigneeId = input.assigneeId;

  const result = await updateIssueFields({ userId }, input.projectId, issue.id, patch);
  if (!result.ok) return fail(result.error);
  refreshesData();
  return { ok: true };
});

export const declineTriageIssue = projectAction('write', async (input: {
  projectId: string;
  id: string;
  reason?: string;
}, { userId }): Promise<TriageActionResult> => {
  const issue = await triageIssue(input.projectId, input.id);
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length > TRIAGE_REASON_MAX) {
    return fail(m.issues_err_reason_length({ max: TRIAGE_REASON_MAX }));
  }

  const target = declineState(await projectStatesQuery(input.projectId));
  if (!target) return fail(m.issues_err_no_canceled());
  // The decline line commits with the state change.
  const result = await updateIssueFields(
    { userId },
    input.projectId,
    issue.id,
    { stateId: target.id },
    {
      extraEvents: () => [
        {
          projectId: input.projectId,
          ticketId: issue.id,
          actorId: userId,
          type: 'triage.declined',
          data: {
            key: issue.key,
            title: issue.title,
            summary: reason ? `declined from triage: ${reason}` : 'declined from triage',
            ...(reason ? { reason } : {}),
          },
        },
      ],
    },
  );
  if (!result.ok) return fail(result.error);
  refreshesData();
  return { ok: true };
});

export const markTriageDuplicate = projectAction('write', async (input: {
  projectId: string;
  id: string;
  originalId: string;
}, { userId }): Promise<TriageActionResult> => {
  const issue = await triageIssue(input.projectId, input.id);
  if (typeof input.originalId !== 'string' || !input.originalId) {
    return fail(m.issues_err_pick_original());
  }
  if (input.originalId === issue.id) {
    return fail(m.issues_err_self_duplicate());
  }

  // The relation service checks the original is in this project and not
  // trashed, writes relation.created on both issues and moves this one to the
  // "Duplicate" state.
  const result = await createIssueRelation(userId, input.projectId, {
    ticketId: issue.id,
    relatedTicketId: input.originalId,
    kind: 'duplicate_of',
  });
  if (!result.ok) return result;
  refreshesData();
  return result;
});

export type TriageSuggestionsResult = ActionResult<{ suggestions: TriageSuggestions }>;

/** How many similar issues vote on the suggestions. */
const SUGGESTION_NEIGHBORS = 8;

/**
 * Heuristic suggestions (labels, assignee, priority, likely duplicate) for a
 * triage issue, voted by its most similar issues. Read level: anyone who can
 * see the queue sees them; applying goes through the normal write actions.
 */
export const getTriageSuggestions = projectAction('read', async (input: {
  projectId: string;
  id: string;
}, { userId }): Promise<TriageSuggestionsResult> => {
  const issue = await triageIssue(input.projectId, input.id);

  const [similar, [projectLabels, members]] = await Promise.all([
    findSimilarIssues(userId, input.projectId, {
      title: issue.title,
      description: issue.description ? stripMentions(issue.description) : null,
      excludeIds: [issue.id],
      limit: SUGGESTION_NEIGHBORS,
      minScore: 0.25,
    }),
    db.batch([
      db
        .select({ id: labels.id, name: labels.name, color: labels.color })
        .from(labels)
        .where(eq(labels.projectId, input.projectId))
        .orderBy(asc(labels.name)),
      db
        .select({ id: users.id, name: users.name, image: users.image })
        .from(projectMembers)
        .innerJoin(users, eq(projectMembers.userId, users.id))
        .where(eq(projectMembers.projectId, input.projectId)),
    ]),
  ]);

  return {
    ok: true,
    suggestions: suggestTriage(issue, similar, { labels: projectLabels, members }),
  };
});
