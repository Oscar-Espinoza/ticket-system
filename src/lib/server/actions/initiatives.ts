// Initiative mutations. Initiatives belong to a workspace, so these authorize
// with authorizeWorkspaceAction (delete: workspace admin or the initiative's
// owner). Linking an epic also needs write access to the epic's project, and
// the project must sit in the initiative's workspace.

import { m } from '@/lib/i18n';
import { and, eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { epics, initiatives, projects } from '@/db/schema';
import { projectAction } from '@/lib/action-auth';
import { isDateString } from '@/lib/dates';
import {
  fail,
  refreshesData,
  refuse,
  requiredText,
  sentFields,
  type ActionResult,
} from '@/lib/server/action-kit';
import { workspaceAction } from '@/lib/server/workspace-authz';
import { getWorkspaceMembership } from '@/lib/workspace-access';
import { workspaceRoleAllows } from '@/lib/workspace-types';
import {
  INITIATIVE_DESCRIPTION_MAX,
  INITIATIVE_NAME_MAX,
  isInitiativeStatus,
  type InitiativeStatus,
} from '@/lib/initiative-model';

export type InitiativeActionResult = ActionResult<{ id?: string }>;

/** A workspace member, by workspace id (slugs are for URLs). */
async function isWorkspaceMember(workspaceId: string, userId: string) {
  const membership = await getWorkspaceMembership(workspaceId, userId);
  return membership?.workspaceId === workspaceId;
}

export interface InitiativeInput {
  name?: string;
  description?: string | null;
  status?: InitiativeStatus;
  ownerId?: string | null;
  targetDate?: string | null;
}

function validate(workspaceId: string, input: InitiativeInput) {
  return sentFields(input, {
    name: (value) => requiredText(value, 'name', INITIATIVE_NAME_MAX),
    description: (value) => {
      if (value !== null && (typeof value !== 'string' || value.length > INITIATIVE_DESCRIPTION_MAX)) {
        refuse(m.projects_err_description_long(), 'description');
      }
      return value?.trim() ? value : null;
    },
    status: (value) => (isInitiativeStatus(value) ? value : refuse(m.projects_err_invalid_status(), 'status')),
    ownerId: async (value) => {
      if (value !== null && (typeof value !== 'string' || !(await isWorkspaceMember(workspaceId, value)))) {
        refuse(m.projects_err_owner_member(), 'ownerId');
      }
      return value;
    },
    targetDate: (value) =>
      value === null || isDateString(value) ? value : refuse(m.projects_err_invalid_date(), 'targetDate'),
  });
}

export const createInitiative = workspaceAction('member', async (
  input: InitiativeInput & { workspaceId: string },
  { membership },
): Promise<InitiativeActionResult> => {
  const { workspaceId, userId } = membership;

  const changes = await validate(workspaceId, { ...input, name: input.name ?? '' });
  const now = new Date();
  const id = crypto.randomUUID();
  await db.insert(initiatives).values({
    id,
    workspaceId,
    name: changes.name!,
    description: changes.description ?? null,
    status: changes.status ?? 'planned',
    ownerId: changes.ownerId === undefined ? userId : changes.ownerId,
    targetDate: changes.targetDate ?? null,
    createdAt: now,
    updatedAt: now,
  });
  refreshesData();
  return { ok: true, id };
});

export const updateInitiative = workspaceAction('member', async (input: {
  workspaceId: string;
  id: string;
  patch: InitiativeInput;
}, { membership }): Promise<InitiativeActionResult> => {
  const { workspaceId } = membership;

  const changes = await validate(workspaceId, input.patch ?? {});
  if (Object.keys(changes).length === 0) return { ok: true, id: input.id };
  const updated = await db
    .update(initiatives)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(initiatives.id, input.id), eq(initiatives.workspaceId, workspaceId)))
    .returning({ id: initiatives.id });
  if (updated.length === 0) return fail(m.projects_err_initiative_not_found());
  refreshesData();
  return { ok: true, id: input.id };
});

/** Workspace admins or the initiative's owner. Linked epics are unlinked (FK set null). */
export const deleteInitiative = workspaceAction('member', async (input: {
  workspaceId: string;
  id: string;
}, { membership }): Promise<InitiativeActionResult> => {
  const { workspaceId, userId, role } = membership;

  const [initiative] = await db
    .select({ id: initiatives.id, ownerId: initiatives.ownerId })
    .from(initiatives)
    .where(and(eq(initiatives.id, input.id), eq(initiatives.workspaceId, workspaceId)))
    .limit(1);
  if (!initiative) return fail(m.projects_err_initiative_not_found());
  if (!workspaceRoleAllows(role, 'admin') && initiative.ownerId !== userId) {
    return fail(m.projects_err_initiative_delete_forbidden());
  }
  await db.delete(initiatives).where(eq(initiatives.id, initiative.id));
  refreshesData();
  return { ok: true };
});

/** Link (or with null, unlink) an epic to an initiative of its project's workspace. */
export const setEpicInitiative = projectAction('write', async (input: {
  projectId: string;
  epicId: string;
  initiativeId: string | null;
}, { userId }): Promise<InitiativeActionResult> => {
  const [epic] = await db
    .select({
      id: epics.id,
      workspaceId: projects.workspaceId,
    })
    .from(epics)
    .innerJoin(projects, eq(epics.projectId, projects.id))
    .where(and(eq(epics.id, input.epicId), eq(epics.projectId, input.projectId)))
    .limit(1);
  if (!epic) return fail(m.projects_err_epic_not_found());

  if (input.initiativeId !== null) {
    if (typeof input.initiativeId !== 'string' || !epic.workspaceId) {
      return fail(m.projects_err_project_no_workspace());
    }
    const [initiative] = await db
      .select({ id: initiatives.id, workspaceId: initiatives.workspaceId })
      .from(initiatives)
      .where(
        and(eq(initiatives.id, input.initiativeId), eq(initiatives.workspaceId, epic.workspaceId)),
      )
      .limit(1);
    if (!initiative || !(await isWorkspaceMember(initiative.workspaceId, userId))) {
      return fail(m.projects_err_initiative_not_found());
    }
  }

  await db
    .update(epics)
    .set({ initiativeId: input.initiativeId, updatedAt: new Date() })
    .where(and(eq(epics.id, epic.id), eq(epics.projectId, input.projectId)));

  refreshesData();
  return { ok: true };
});
