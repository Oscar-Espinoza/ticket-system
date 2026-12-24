// Similar-issue lookups (read level) for duplicate hints: the new-issue dialog
// and the issue detail's "Similar issues" section. Advisory only — callers
// treat any error as "no hints".

import { projectAction } from '@/lib/action-auth';
import { fail, type ActionResult } from '@/lib/server/action-kit';
import { findIssuesSimilarTo, findSimilarIssues, type SimilarIssue } from '@/lib/similarity';
import { m } from '@/lib/i18n';

export type SimilarResult = ActionResult<{ similar: SimilarIssue[] }>;

/** Title typed in the new-issue dialog → up to 3 possible duplicates. */
export const findPossibleDuplicates = projectAction('read', async (input: {
  projectId: string;
  title: string;
  description?: string;
}, { userId }): Promise<SimilarResult> => {
  if (typeof input.title !== 'string') return fail(m.issues_err_invalid_title());
  const similar = await findSimilarIssues(userId, input.projectId, {
    title: input.title,
    description: typeof input.description === 'string' ? input.description : null,
    limit: 3,
  });
  return { ok: true, similar };
});

/**
 * Issues similar to an existing one, minus the ones already tied to it
 * (relations in either direction, its parent and its sub-issues).
 */
export const getSimilarIssues = projectAction('read', async (input: {
  projectId: string;
  ticketId: string;
}, { userId }): Promise<SimilarResult> => {
  if (typeof input.ticketId !== 'string' || !input.ticketId) return fail(m.issues_err_issue_not_found());
  const similar = await findIssuesSimilarTo(userId, input.projectId, input.ticketId);
  return similar ? { ok: true, similar } : fail(m.issues_err_issue_not_found());
});
