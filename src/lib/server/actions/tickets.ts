// Issue server actions: authorize (session + membership + role level) → the
// issue service (validation, write, activity/events) → refresh the page data. The service
// scopes every write by (issue id, project id) and checks every referenced id
// belongs to the project, so ids from another project match nothing.

import { authorizeProjectAction, projectAction, type AccessLevel } from '@/lib/action-auth';
import { refreshesData, type ActionResult } from '@/lib/server/action-kit';
import * as issues from '@/lib/issue-service';
import type { IssueField, IssuePatch, IssueRow, OrderShift } from '@/lib/issue-model';

export type TicketActionResult = ActionResult<{ ticket?: IssueRow }, IssueField>;

export type BulkTicketActionResult = ActionResult<{ tickets: IssueRow[] }, IssueField>;

export type CreateTicketInput = issues.CreateIssueInput & {
  projectId: string;
  /** Idempotency key: a client-chosen UUID for the new issue (see CreateIssueOptions.id). */
  clientId?: string;
};

function toResult(result: issues.IssueResult | issues.PurgeResult): TicketActionResult {
  if (!result.ok) return result;
  return 'issue' in result ? { ok: true, ticket: result.issue } : { ok: true };
}

export const createTicket = projectAction('write', async (
  input: CreateTicketInput,
  { userId },
): Promise<TicketActionResult> => {
  const { projectId, clientId, ...fields } = input;
  const result = await issues.createIssue(
    { userId },
    projectId,
    fields,
    clientId === undefined ? undefined : { id: clientId },
  );
  if (result.ok) refreshesData();
  return toResult(result);
});

export const updateIssue = projectAction('write', async (input: {
  projectId: string;
  id: string;
  patch: IssuePatch;
  shifts?: OrderShift[];
  /** Set by the collaborative description editor for its own snapshot saves. */
  descriptionSource?: 'collab';
}, { userId }): Promise<TicketActionResult> => {
  const result = await issues.updateIssueFields(
    { userId },
    input.projectId,
    input.id,
    input.patch,
    { shifts: input.shifts, descriptionSource: input.descriptionSource === 'collab' ? 'collab' : undefined },
  );
  if (result.ok) refreshesData();
  return toResult(result);
});

export const bulkUpdateIssues = projectAction('write', async (input: {
  projectId: string;
  ids: string[];
  patch: IssuePatch;
}, { userId }): Promise<BulkTicketActionResult> => {
  const result = await issues.bulkUpdate(
    { userId },
    input.projectId,
    input.ids,
    input.patch,
  );
  if (!result.ok) return result;
  refreshesData();
  return { ok: true, tickets: result.issues };
});

type IssueRef = { projectId: string; id: string };

const oneAction = (level: AccessLevel, change: typeof issues.archive | typeof issues.purge) =>
  projectAction(level, async (input: IssueRef, { userId }): Promise<TicketActionResult> => {
    const result = await change({ userId }, input.projectId, input.id);
    if (result.ok) refreshesData();
    return toResult(result);
  });

export const archiveIssue = oneAction('write', issues.archive);
export const unarchiveIssue = oneAction('write', issues.unarchive);
/** Soft delete: moves the issue to the trash (restorable). */
export const deleteTicket = oneAction('write', issues.softDelete);
/** Out of the trash and/or archive, back into the active list. */
export const restoreIssue = oneAction('write', issues.restore);
/** Permanent delete — project admins only. */
export const purgeIssue = oneAction('admin', issues.purge);

type IssueRefs = { projectId: string; ids: string[] };

// Batched lifecycle: one authorization, one write batch (≤ BULK_MAX ids).
const manyAction = (change: typeof issues.archiveMany) =>
  projectAction('write', async (input: IssueRefs, { userId }): Promise<BulkTicketActionResult> => {
    const result = await change({ userId }, input.projectId, input.ids);
    if (!result.ok) return result;
    refreshesData();
    return { ok: true, tickets: result.issues };
  });

export const archiveIssues = manyAction(issues.archiveMany);
export const unarchiveIssues = manyAction(issues.unarchiveMany);
/** Soft delete several issues (trash, restorable). */
export const deleteTickets = manyAction(issues.softDeleteMany);
export const restoreIssues = manyAction(issues.restoreMany);

/** The collaborative editor adopted the stored description (see markDescriptionProjected). */
export async function markDescriptionProjected(input: {
  projectId: string;
  id: string;
  markdown: string;
}): Promise<{ ok: boolean }> {
  const authz = await authorizeProjectAction(input?.projectId, 'write');
  if (!authz.ok) return { ok: false };
  return { ok: await issues.markDescriptionProjected(input.projectId, input.id, input.markdown) };
}
