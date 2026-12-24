// Project member management: remove, change role, transfer ownership.
//
// Who may do what lives in @/lib/roles (shared with the UI): the owner manages
// everyone but themselves; admins manage member and guest rows and can only
// hand out member/guest. The owner row changes only
// through transferOwnership. Every action authorizes with the session first
// and scopes the target row by (id, projectId), so ids can't reach across
// projects. neon-http: multi-row changes go through db.batch.

import { m } from '@/lib/i18n';
import { and, eq, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { projectMembers, projects, users } from '@/db/schema';
import { hasPgCode } from '@/lib/db-errors';
import { authorizeProjectAction } from '@/lib/action-auth';
import { commitWithEvents, prepareIssueEvents, publishIssueEvents } from '@/lib/events';
import {
  fail,
  FORBIDDEN,
  formField,
  refreshesData,
  type ActionResult,
} from '@/lib/server/action-kit';
import { PROJECT_ROLE_LABEL, canManageMember, canSetRole, type ProjectRole } from '@/lib/roles';

export type RemoveMemberState = {
  errors?: {
    server?: string;
  };
  success?: boolean;
};

export type MemberActionResult = ActionResult;

async function loadTarget(projectId: string, memberId: string) {
  if (!memberId) return null;
  const [row] = await db
    .select({
      id: projectMembers.id,
      userId: projectMembers.userId,
      role: projectMembers.role,
      name: users.name,
    })
    .from(projectMembers)
    .innerJoin(users, eq(projectMembers.userId, users.id))
    .where(and(eq(projectMembers.id, memberId), eq(projectMembers.projectId, projectId)))
    .limit(1);
  return row ?? null;
}

/**
 * First statements of every batch here: lock the project, then the caller's and
 * the target's rows (the order revokeWorkspaceMembership uses too), and abort
 * the batch (division by zero, 22012) if either role changed since it was read.
 * Without it a removal crossing a transfer leaves no owner, and two transfers
 * leave two.
 */
function lockRoles(projectId: string, ...rows: { userId: string; role: ProjectRole }[]) {
  const expected = sql.join(rows.map(({ userId, role }) => sql`(${userId}, ${role})`), sql`, `);
  const project = db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for('no key update');
  return [project, db.execute(sql`
    select 1 / (case when (select count(*) from (
      select pm.id from ${projectMembers} pm
      join (values ${expected}) as expected(user_id, role) on expected.user_id = pm.user_id and expected.role = pm.role::text
      where pm.project_id = ${projectId}
      order by pm.id for update of pm
    ) held) = ${rows.length} then 1 else 0 end) as ok
  `)] as const;
}

/** Runs the batch; false when a role changed meanwhile and nothing was written. */
async function rolesHeld(write: () => Promise<unknown>) {
  try {
    await write();
    return true;
  } catch (err) {
    if (hasPgCode(err, '22012') || hasPgCode(err, '40P01')) return false;
    throw err;
  }
}

export async function removeMember(
  _prevState: RemoveMemberState,
  formData: FormData,
): Promise<RemoveMemberState> {
  const projectId = formField(formData, 'projectId');
  const memberId = formField(formData, 'memberId');
  if (!projectId || !memberId) {
    return { errors: { server: m.projects_err_missing_fields() } };
  }

  const authz = await authorizeProjectAction(projectId, 'admin');
  if (!authz.ok) return { errors: { server: authz.error } };

  const target = await loadTarget(projectId, memberId);
  if (!target) return { errors: { server: m.projects_err_member_not_found() } };
  if (target.userId === authz.userId) {
    return { errors: { server: m.projects_err_cannot_remove_self() } };
  }
  if (target.role === 'owner') {
    return { errors: { server: m.projects_err_owner_cannot_be_removed() } };
  }
  if (!canManageMember(authz.role, target.role)) {
    return { errors: { server: 'Forbidden' } };
  }

  const removed = await rolesHeld(() => commitWithEvents(
    [
      ...lockRoles(projectId, authz, target),
      db.delete(projectMembers).where(and(eq(projectMembers.id, memberId), eq(projectMembers.projectId, projectId))),
    ],
    [
      {
        projectId,
        ticketId: null,
        actorId: authz.userId,
        type: 'member.removed',
        data: { userId: target.userId, name: target.name, summary: `removed ${target.name}` },
      },
    ],
  ));
  if (!removed) return { errors: { server: m.projects_err_member_changed() } };

  refreshesData();
  return { success: true };
}

export async function updateMemberRole(input: {
  projectId: string;
  memberId: string;
  role: ProjectRole;
}): Promise<MemberActionResult> {
  const authz = await authorizeProjectAction(input?.projectId, 'admin');
  if (!authz.ok) return authz;

  const target = await loadTarget(input.projectId, input.memberId);
  if (!target) return fail(m.projects_err_member_not_found());
  if (target.userId === authz.userId) {
    return fail(m.projects_err_cannot_change_own_role());
  }
  if (target.role === input.role) return { ok: true };
  if (!canSetRole(authz.role, target.role, input.role)) {
    return FORBIDDEN;
  }

  const changed = await rolesHeld(() => commitWithEvents(
    [
      ...lockRoles(input.projectId, authz, target),
      db
        .update(projectMembers)
        .set({ role: input.role })
        .where(and(eq(projectMembers.id, target.id), eq(projectMembers.projectId, input.projectId))),
    ],
    [
      {
        projectId: input.projectId,
        ticketId: null,
        actorId: authz.userId,
        type: 'member.role_changed',
        data: {
          userId: target.userId,
          name: target.name,
          from: target.role,
          to: input.role,
          summary: `changed ${target.name}'s role to ${PROJECT_ROLE_LABEL[input.role]}`,
        },
      },
    ],
  ));
  if (!changed) return fail(m.projects_err_member_changed());

  refreshesData();
  return { ok: true };
}

/** Owner only. The new owner's row becomes owner, the old owner becomes admin. */
export async function transferOwnership(input: {
  projectId: string;
  memberId: string;
}): Promise<MemberActionResult> {
  const authz = await authorizeProjectAction(input?.projectId, 'admin');
  if (!authz.ok) return authz;
  if (authz.role !== 'owner') return fail(m.projects_err_only_owner_transfer());

  const target = await loadTarget(input.projectId, input.memberId);
  if (!target) return fail(m.projects_err_member_not_found());
  if (target.userId === authz.userId) return fail(m.projects_err_already_own());

  const now = new Date();
  const { stored, insert } = prepareIssueEvents([
    {
      projectId: input.projectId,
      ticketId: null,
      actorId: authz.userId,
      type: 'project.ownership_transferred',
      data: {
        userId: target.userId,
        name: target.name,
        summary: `transferred ownership to ${target.name}`,
      },
    },
  ]);
  // One batch (one transaction) so the project never has two owners or none.
  const transferred = await rolesHeld(() => db.batch([
    ...lockRoles(input.projectId, authz, target),
    db
      .update(projectMembers)
      .set({ role: 'admin' })
      .where(
        and(
          eq(projectMembers.projectId, input.projectId),
          eq(projectMembers.userId, authz.userId),
        ),
      ),
    db
      .update(projectMembers)
      .set({ role: 'owner' })
      .where(
        and(eq(projectMembers.id, target.id), eq(projectMembers.projectId, input.projectId)),
      ),
    db
      .update(projects)
      .set({ ownerId: target.userId, updatedAt: now })
      .where(eq(projects.id, input.projectId)),
    insert,
  ]));
  if (!transferred) return fail(m.projects_err_member_changed());
  publishIssueEvents(stored);

  refreshesData();
  return { ok: true };
}
