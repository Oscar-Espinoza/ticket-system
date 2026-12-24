// Project ("team") settings: details, issue key, deletion.
//
// Every action resolves the session and the caller's project role itself —
// the settings UI hiding controls is UX only. Owner/admin may edit details;
// changing the key and deleting are owner-only (they break links for everyone).
// Team structure: parent team (sub-teams) and visibility (private teams)
// are admin settings.

import { m } from '@/lib/i18n';
import { redirect } from '@/lib/kit/request';
import { and, eq, sql } from 'drizzle-orm';

import { projectAction } from '@/lib/action-auth';
import { db } from '@/lib/db';
import { isUniqueViolation } from '@/lib/db-errors';
import { projectMembers, projects, tickets } from '@/db/schema';
import { isEstimateScale } from '@/lib/estimates';
import type { ProjectRole } from '@/lib/roles';
import { fail, failFields, refreshesData, refuse, trimmed, type ActionResult } from '@/lib/server/action-kit';
import { projectKeyError, projectNameError } from '@/lib/server/project-create';

/** Changing the key and deleting break links for everyone, so only the owner may. */
const ownerOnly = (role: ProjectRole) => {
  if (role !== 'owner') refuse(m.settings_err_forbidden());
};

export const updateProjectDetails = projectAction('admin', async (
  { projectId, ...input }: { projectId: string; name: string; description: string; estimateScale: string },
): Promise<ActionResult> => {
  const name = trimmed(input.name);
  const description = trimmed(input.description);
  const { estimateScale } = input;
  if (!isEstimateScale(estimateScale)) {
    return fail(m.settings_err_estimate_scale(), 'estimateScale');
  }
  const refused = failFields({
    name: projectNameError(name),
    description: description.length > 2000 && m.settings_err_description_max(),
  });
  if (refused) return refused;

  await db
    .update(projects)
    .set({ name, description: description || null, estimateScale, updatedAt: new Date() })
    .where(eq(projects.id, projectId));

  refreshesData();
  return { ok: true };
});

export const changeProjectKey = projectAction('admin', async (
  { projectId, ...input }: { projectId: string; ticketKey: string },
  { role },
): Promise<ActionResult> => {
  ownerOnly(role);
  const ticketKey = trimmed(input.ticketKey);
  const keyError = projectKeyError(ticketKey);
  if (keyError) return fail(keyError, 'ticketKey');

  // Issue identifiers are derived (`${ticketKey}-${ticketNumber}`), so this one
  // write renames every issue in the project.
  try {
    await db
      .update(projects)
      .set({ ticketKey, updatedAt: new Date() })
      .where(eq(projects.id, projectId));
  } catch (err) {
    if (isUniqueViolation(err)) {
      return fail(m.settings_err_key_in_use(), 'ticketKey');
    }
    throw err;
  }

  refreshesData();
  return { ok: true };
});

export const deleteProject = projectAction('admin', async (
  { projectId, confirm }: { projectId: string; confirm: string },
  { role },
): Promise<ActionResult> => {
  ownerOnly(role);
  const [project] = await db
    .select({ name: projects.name })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) return fail(m.settings_err_project_not_found());
  // Re-checked here, not just in the dialog, so a replayed request can't skip it.
  if (trimmed(confirm) !== project.name) {
    return fail(m.settings_err_type_name(), 'confirm');
  }

  // ticket.state_id is ON DELETE RESTRICT, so letting the project cascade
  // delete tickets and workflow states in one go can trip it depending on
  // cascade order. Tickets go first, in the same batch (one transaction).
  await db.batch([
    db.delete(tickets).where(eq(tickets.projectId, projectId)),
    db.delete(projects).where(eq(projects.id, projectId)),
  ]);

  refreshesData();
  redirect('/dashboard');
});

// ---------------------------------------------------------------------------
// Team structure: parent team + visibility
// ---------------------------------------------------------------------------

// Not exported: every export of an actions module becomes a remote command.
const PROJECT_VISIBILITIES = ['private', 'workspace'] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

/**
 * Sub-teams: the parent must share this project's (non-null) workspace, the
 * caller must be a member of it, and it can't be this project or one of its
 * sub-teams. null clears it.
 */
export const updateProjectParent = projectAction('admin', async (
  { projectId, parentId: sentParent }: { projectId: string; parentId: string | null },
  { userId },
): Promise<ActionResult> => {
  const parentId = trimmed(sentParent) || null;
  if (parentId) {
    if (parentId === projectId) return fail(m.settings_err_own_parent(), 'parentId');
    const [child] = await db
      .select({ workspaceId: projects.workspaceId })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    const [parent] = await db
      .select({ workspaceId: projects.workspaceId, role: projectMembers.role })
      .from(projects)
      .innerJoin(
        projectMembers,
        and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId)),
      )
      .where(eq(projects.id, parentId))
      .limit(1);
    if (!child?.workspaceId) {
      return fail(m.settings_err_add_to_workspace(), 'parentId');
    }
    if (!parent || parent.workspaceId !== child.workspaceId) {
      return fail(m.settings_err_same_workspace(), 'parentId');
    }
    // Walk up from the candidate parent; meeting this project means a cycle.
    const [cycle] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, projectId),
          sql`${projects.id} in (
            with recursive ancestors(id, parent_id, depth) as (
              select p.id, p.parent_id, 0 from ${projects} p where p.id = ${parentId}
              union all
              select a.id, a.parent_id, ancestors.depth + 1
              from ${projects} a join ancestors on a.id = ancestors.parent_id
              where ancestors.depth < 50
            )
            select id from ancestors
          )`,
        ),
      )
      .limit(1);
    if (cycle) return fail(m.settings_err_nested(), 'parentId');
  }

  await db
    .update(projects)
    .set({ parentId, updatedAt: new Date() })
    .where(eq(projects.id, projectId));
  refreshesData();
  return { ok: true };
});

/** Private teams: 'private' (members only) or 'workspace' (discoverable, joinable). */
export const updateProjectVisibility = projectAction('admin', async (
  { projectId, visibility }: { projectId: string; visibility: ProjectVisibility },
): Promise<ActionResult> => {
  if (!PROJECT_VISIBILITIES.includes(visibility)) {
    return fail(m.settings_err_visibility(), 'visibility');
  }

  await db
    .update(projects)
    .set({ visibility, updatedAt: new Date() })
    .where(eq(projects.id, projectId));
  refreshesData();
  return { ok: true };
});
