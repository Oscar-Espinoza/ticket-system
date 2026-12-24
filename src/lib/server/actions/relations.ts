// Issue relation actions: authorize (session + membership + role) → the
// relations DAL (which scopes every id to the project) → refresh the page data.

import { projectAction } from '@/lib/action-auth';
import {
  createIssueRelation,
  deleteIssueRelation,
  listIssueRelations,
  type AddableRelationKind,
  type IssueRelationView,
  type RelationResult,
} from '@/lib/relations';
import { fail, refreshesData, type ActionResult } from '@/lib/server/action-kit';
import { m } from '@/lib/i18n';

export type GetRelationsResult = ActionResult<{ relations: IssueRelationView[] }>;

export const getIssueRelations = projectAction('read', async (input: {
  projectId: string;
  ticketId: string;
}): Promise<GetRelationsResult> => {
  if (typeof input.ticketId !== 'string' || !input.ticketId) return fail(m.issues_err_issue_not_found());
  return { ok: true, relations: await listIssueRelations(input.projectId, input.ticketId) };
});

export const addIssueRelation = projectAction('write', async (input: {
  projectId: string;
  ticketId: string;
  relatedTicketId: string;
  kind: AddableRelationKind;
}, { userId }): Promise<RelationResult> => {
  const result = await createIssueRelation(userId, input.projectId, input);
  if (result.ok) refreshesData();
  return result;
});

export const removeIssueRelation = projectAction('write', async (input: {
  projectId: string;
  relationId: string;
}, { userId }): Promise<RelationResult> => {
  const result = await deleteIssueRelation(userId, input.projectId, input.relationId);
  if (result.ok) refreshesData();
  return result;
});
