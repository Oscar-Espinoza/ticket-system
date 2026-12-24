// Workspaces: an optional grouping of projects ("teams") with its own members.
//
// Roles: owner (one; deletes the workspace, changes roles), admin (manages
// projects and members), member (sees the workspace, creates projects in it).
// Workspace membership never grants access to a project's data — that still
// needs project membership. Moving a project in or out of a workspace needs
// project admin (you decide where your project lives) plus workspace admin to
// add it. Every action resolves the session itself; ids from the client are
// re-scoped to the workspace in every query.

import { redirect } from '@/lib/kit/request';
import { and, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';

import { parseBrand, type Brand } from '@/lib/branding';
import { recordWorkspaceEvent } from '@/lib/audit';
import { db } from '@/lib/db';
import {
  projectMembers,
  projects,
  users,
  workspaceInvitations,
  workspaceMembers,
  workspaces,
} from '@/db/schema';
import { getSession } from '@/lib/session';
import { authorizeProjectAction, userAction } from '@/lib/action-auth';
import {
  emailAddress,
  fail,
  FORBIDDEN,
  NOT_AUTHENTICATED,
  refreshesData,
  refuse,
  requiredText,
  type ActionResult,
} from '@/lib/server/action-kit';
import { createProjectRecord, firstProjectError } from '@/lib/server/project-create';
import { workspaceAction } from '@/lib/server/workspace-authz';
import { isUniqueViolation } from '@/lib/db-errors';
import { getSharedProjects } from '@/lib/project-access';
import {
  getPendingWorkspaceInvite,
  newWorkspaceInviteToken,
  revokeWorkspaceMembership,
  WORKSPACE_INVITE_TTL_MS,
  workspaceInviteUrl,
  type WorkspaceInviteRole,
  type WorkspaceMembership,
} from '@/lib/workspace-access';
import { inviteRolesFor, workspaceRoleAllows } from '@/lib/workspace-types';
import { sendEmail } from '@/lib/email';
import { m } from '@/lib/i18n';
import { inviteLocale } from '@/lib/server/invite-locale';
import { withLocale } from '@/lib/server/i18n';
import { isValidSlug, slugify } from '@/lib/workspace-slug';

export type WorkspaceField =
  | 'name'
  | 'slug'
  | 'confirm'
  | 'email'
  | 'role'
  | 'ticketKey'
  | 'projectId'
  | 'templateId';

export type WorkspaceActionResult = ActionResult<
  { slug?: string; added?: boolean; emailed?: boolean; url?: string },
  WorkspaceField
>;

const NAME_MAX = 60;

// ---------------------------------------------------------------------------
// Workspace lifecycle
// ---------------------------------------------------------------------------

export const createWorkspace = userAction(async (input: {
  name: string;
  slug?: string;
}, { userId }): Promise<WorkspaceActionResult> => {
  const name = requiredText(input?.name, 'name', NAME_MAX);
  const slug = (typeof input.slug === 'string' && input.slug.trim()) || slugify(name);
  if (!isValidSlug(slug)) {
    return fail(m.auth_ws_slug_invalid(), 'slug');
  }

  const id = crypto.randomUUID();
  const now = new Date();
  try {
    await db.batch([
      db.insert(workspaces).values({
        id,
        name,
        slug,
        ownerId: userId,
        createdAt: now,
        updatedAt: now,
      }),
      db.insert(workspaceMembers).values({
        id: crypto.randomUUID(),
        workspaceId: id,
        userId,
        role: 'owner',
        createdAt: now,
      }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) {
      return fail(m.auth_ws_slug_taken(), 'slug');
    }
    throw err;
  }

  refreshesData();
  return { ok: true, slug };
});

export const saveBranding = workspaceAction('admin', async (input: {
  workspaceId: string;
  branding: Brand | null;
}, { membership, userId }): Promise<WorkspaceActionResult> => {
  const branding = parseBrand(input.branding);
  if (input.branding !== null && !branding) return fail(m.settings_brand_invalid());

  const { workspaceId } = membership;
  const [updated] = await db.update(workspaces)
    .set({ branding, updatedAt: new Date() })
    .where(and(eq(workspaces.id, workspaceId), sql`exists (
      select 1 from ${workspaceMembers} where workspace_id = ${workspaceId}
        and user_id = ${userId} and role in ('admin', 'owner')
    )`))
    .returning({ id: workspaces.id });
  if (!updated) return FORBIDDEN;
  refreshesData();
  return { ok: true };
});

export const renameWorkspace = workspaceAction('admin', async (input: {
  workspaceId: string;
  name: string;
}, { membership }): Promise<WorkspaceActionResult> => {
  const name = requiredText(input.name, 'name', NAME_MAX);

  await db
    .update(workspaces)
    .set({ name, updatedAt: new Date() })
    .where(eq(workspaces.id, membership.workspaceId));
  refreshesData();
  return { ok: true, slug: membership.slug };
});

/** Owner only; the typed name is re-checked here. Projects are un-grouped (FK set null). */
export const deleteWorkspace = workspaceAction('owner', async (input: {
  workspaceId: string;
  confirm: string;
}, { membership }): Promise<WorkspaceActionResult> => {
  if ((input.confirm ?? '').trim() !== membership.name) {
    return fail(m.auth_ws_confirm_name(), 'confirm');
  }

  await db.delete(workspaces).where(eq(workspaces.id, membership.workspaceId));
  refreshesData();
  redirect('/dashboard');
});

export const leaveWorkspace = workspaceAction('member', async (
  input: { workspaceId: string },
  { membership, userId },
): Promise<WorkspaceActionResult> => {
  if (membership.role === 'owner') {
    return fail(m.auth_ws_owner_cant_leave());
  }

  const revoked = await revokeWorkspaceMembership(membership.workspaceId, userId);
  if (!revoked) return fail(m.auth_ws_owner_cant_leave());
  refreshesData();
  redirect('/dashboard');
});

// ---------------------------------------------------------------------------
// Projects (teams) in the workspace
// ---------------------------------------------------------------------------

export const addProjectToWorkspace = workspaceAction('admin', async (input: {
  workspaceId: string;
  projectId: string;
}, { membership }): Promise<WorkspaceActionResult> => {
  const project = await authorizeProjectAction(input.projectId, 'admin');
  if (!project.ok) {
    return fail(m.auth_ws_need_project_admin(), 'projectId');
  }

  // Sub-team links never cross workspaces: the project leaves its old parent
  // and its sub-teams (still in the old workspace) are detached.
  await db.batch([
    // By id, as revokeWorkspaceMembership locks them, so the two never wait for each other.
    db.select({ id: projects.id }).from(projects).where(or(eq(projects.id, input.projectId), eq(projects.parentId, input.projectId))).orderBy(projects.id).for('no key update'),
    db
      .update(projects)
      .set({ workspaceId: membership.workspaceId, parentId: null, updatedAt: new Date() })
      .where(eq(projects.id, input.projectId)),
    detachSubTeams(input.projectId, membership.workspaceId),
  ]);
  refreshesData();
  return { ok: true };
});

/** Workspace admins, or the project's own admins, can take a project out. */
export const removeProjectFromWorkspace = workspaceAction('member', async (input: {
  workspaceId: string;
  projectId: string;
}, { membership }): Promise<WorkspaceActionResult> => {
  if (!workspaceRoleAllows(membership.role, 'admin')) {
    const project = await authorizeProjectAction(input.projectId, 'admin');
    if (!project.ok) return FORBIDDEN;
  }

  const projectId = typeof input.projectId === 'string' ? input.projectId : '';
  const updated = await db
    .update(projects)
    .set({ workspaceId: null, parentId: null, updatedAt: new Date() })
    .where(and(eq(projects.id, projectId), eq(projects.workspaceId, membership.workspaceId)))
    .returning({ id: projects.id });
  if (updated.length === 0) return fail(m.auth_ws_project_not_in_ws());
  // Only once the project is confirmed to have been in this workspace.
  await detachSubTeams(projectId, null);

  refreshesData();
  return { ok: true };
});

/** Sub-teams of `projectId` outside `workspaceId` (null = any) lose their parent. */
function detachSubTeams(projectId: string, workspaceId: string | null) {
  return db
    .update(projects)
    .set({ parentId: null })
    .where(
      and(
        eq(projects.parentId, projectId),
        workspaceId
          ? or(isNull(projects.workspaceId), ne(projects.workspaceId, workspaceId))
          : undefined,
      ),
    );
}

/** createProject inside the workspace; `templateId` seeds it from a project template. */
export const createWorkspaceProject = workspaceAction('member', async (input: {
  workspaceId: string;
  name: string;
  ticketKey: string;
  templateId?: string;
}, { userId, membership }): Promise<WorkspaceActionResult & { projectId?: string }> => {
  const created = await createProjectRecord({
    userId,
    name: typeof input.name === 'string' ? input.name.trim() : '',
    ticketKey: typeof input.ticketKey === 'string' ? input.ticketKey.trim() : '',
    templateId: typeof input.templateId === 'string' ? input.templateId : '',
    workspaceId: membership.workspaceId,
  });
  if (!created.ok) return firstProjectError(created.errors);
  const { projectId } = created;

  refreshesData();
  return { ok: true, projectId };
});

/**
 * Private teams: any workspace member may join a project of the
 * workspace whose visibility is 'workspace', as a member. Private projects
 * answer "not found" so their existence doesn't leak.
 */
export const joinWorkspaceProject = workspaceAction('member', async (input: {
  workspaceId: string;
  projectId: string;
}, { membership, userId }): Promise<WorkspaceActionResult & { projectId?: string }> => {
  const projectId = typeof input.projectId === 'string' ? input.projectId : '';
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(
      and(
        eq(projects.id, projectId),
        eq(projects.workspaceId, membership.workspaceId),
        eq(projects.visibility, 'workspace'),
      ),
    )
    .limit(1);
  if (!project) return fail(m.auth_project_not_found(), 'projectId');

  await db
    .insert(projectMembers)
    .values({
      id: crypto.randomUUID(),
      projectId,
      userId,
      role: 'member',
      createdAt: new Date(),
    })
    .onConflictDoNothing();
  refreshesData();
  return { ok: true, projectId };
});

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

/**
 * Add someone by email. A person who already shares a project with you is
 * added directly; anyone else gets an emailed, single-use invitation link
 * (a workspace_invitation row — re-inviting replaces the pending one). The
 * reply doesn't say whether an account exists for the address.
 */
export const inviteWorkspaceMember = workspaceAction('admin', async (input: {
  workspaceId: string;
  email: string;
  role: 'admin' | 'member';
}, { membership, userId }): Promise<WorkspaceActionResult> => {
  const email = emailAddress(input.email);
  const role = input.role;
  if ((role !== 'admin' && role !== 'member') || !inviteRolesFor(membership.role).includes(role)) {
    return fail(m.auth_invite_role_not_allowed(), 'role');
  }
  const workspaceId = membership.workspaceId;

  const [target] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);

  const knownToCaller =
    target && (target.id === userId || (await getSharedProjects(userId, target.id)).length > 0);

  if (target && knownToCaller) {
    const [existing] = await db
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, target.id)))
      .limit(1);
    if (existing) return fail(m.auth_ws_already_member({ name: target.name }), 'email');
    try {
      await db.insert(workspaceMembers).values({
        id: crypto.randomUUID(),
        workspaceId,
        userId: target.id,
        role,
        createdAt: new Date(),
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
    refreshesData();
    return { ok: true, added: true };
  }

  const token = newWorkspaceInviteToken();
  const now = new Date();
  // Re-inviting a pending address replaces its row (fresh token and expiry).
  try {
    await db.batch([
      db
        .delete(workspaceInvitations)
        .where(
          and(
            eq(workspaceInvitations.workspaceId, workspaceId),
            eq(workspaceInvitations.email, email),
            isNull(workspaceInvitations.acceptedAt),
          ),
        ),
      db.insert(workspaceInvitations).values({
        id: crypto.randomUUID(),
        workspaceId,
        email,
        role,
        token,
        invitedById: userId,
        expiresAt: new Date(now.getTime() + WORKSPACE_INVITE_TTL_MS),
        createdAt: now,
      }),
    ]);
  } catch (err) {
    if (isUniqueViolation(err)) return fail(m.auth_invite_create_failed());
    throw err;
  }

  const emailed = await sendWorkspaceInviteEmail({
    to: email,
    workspaceName: membership.name,
    inviterId: userId,
    role,
    token,
  });
  refreshesData();
  return { ok: true, added: false, emailed, url: workspaceInviteUrl(token) };
});

async function sendWorkspaceInviteEmail(opts: {
  to: string;
  workspaceName: string;
  inviterId: string;
  role: WorkspaceInviteRole;
  token: string;
}): Promise<boolean> {
  const [inviter] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, opts.inviterId))
    .limit(1);
  // In the invitee's language (the inviter's when the address has no account yet).
  const message = await withLocale(await inviteLocale(opts.to), () => {
    const params = { inviter: inviter?.name ?? m.email_invite_fallback_inviter(), workspace: opts.workspaceName };
    return {
      subject: m.email_invite_workspace_subject(params),
      text: [
        opts.role === 'admin' ? m.email_invite_workspace_admin(params) : m.email_invite_workspace_member(params),
        '',
        m.email_invite_accept({ url: workspaceInviteUrl(opts.token) }),
        '',
        m.email_invite_sign_in({ email: opts.to }),
      ].join('\n'),
    };
  });
  return sendEmail({ to: opts.to, ...message });
}

/** A pending invitation of the caller's workspace that the caller may manage. */
async function manageableInvitation(membership: WorkspaceMembership, invitationId: unknown) {
  if (typeof invitationId !== 'string' || !invitationId) return refuse(m.auth_invite_not_found());
  const [row] = await db
    .select({
      id: workspaceInvitations.id,
      email: workspaceInvitations.email,
      role: workspaceInvitations.role,
      token: workspaceInvitations.token,
    })
    .from(workspaceInvitations)
    .where(
      and(
        eq(workspaceInvitations.id, invitationId),
        eq(workspaceInvitations.workspaceId, membership.workspaceId),
        isNull(workspaceInvitations.acceptedAt),
      ),
    )
    .limit(1);
  // Admins handle member invitations; admin invitations are the owner's.
  return row && inviteRolesFor(membership.role).includes(row.role) ? row : refuse(m.auth_invite_not_found());
}

/** New 7-day expiry (same token, so the earlier email keeps working) + a fresh email. */
export const resendWorkspaceInvitation = workspaceAction('admin', async (input: {
  workspaceId: string;
  invitationId: string;
}, { membership, userId }): Promise<WorkspaceActionResult> => {
  const invitation = await manageableInvitation(membership, input.invitationId);

  await db
    .update(workspaceInvitations)
    .set({ expiresAt: new Date(Date.now() + WORKSPACE_INVITE_TTL_MS), invitedById: userId })
    .where(
      and(
        eq(workspaceInvitations.id, invitation.id),
        eq(workspaceInvitations.workspaceId, membership.workspaceId),
      ),
    );
  const emailed = await sendWorkspaceInviteEmail({
    to: invitation.email,
    workspaceName: membership.name,
    inviterId: userId,
    role: invitation.role,
    token: invitation.token,
  });
  refreshesData();
  return { ok: true, emailed, url: workspaceInviteUrl(invitation.token) };
});

export const revokeWorkspaceInvitation = workspaceAction('admin', async (input: {
  workspaceId: string;
  invitationId: string;
}, { membership }): Promise<WorkspaceActionResult> => {
  const invitation = await manageableInvitation(membership, input.invitationId);

  await db
    .delete(workspaceInvitations)
    .where(
      and(
        eq(workspaceInvitations.id, invitation.id),
        eq(workspaceInvitations.workspaceId, membership.workspaceId),
      ),
    );
  refreshesData();
  return { ok: true };
});

/** Owner only: switch a non-owner member between admin and member. */
export const updateWorkspaceMemberRole = workspaceAction('owner', async (input: {
  workspaceId: string;
  userId: string;
  role: 'admin' | 'member';
}, { userId, membership }): Promise<WorkspaceActionResult> => {
  if (input.role !== 'admin' && input.role !== 'member') {
    return fail(m.auth_ws_pick_role(), 'role');
  }
  if (input.userId === userId) return fail(m.auth_ws_own_role());

  const updated = await db
    .update(workspaceMembers)
    .set({ role: input.role })
    .where(
      and(
        eq(workspaceMembers.workspaceId, membership.workspaceId),
        eq(workspaceMembers.userId, typeof input.userId === 'string' ? input.userId : ''),
        sql`${workspaceMembers.role} <> 'owner'`,
      ),
    )
    .returning({ id: workspaceMembers.id });
  if (updated.length === 0) return fail(m.auth_member_not_found());

  await recordWorkspaceEvent(membership.workspaceId, {
    actorId: userId,
    type: 'workspace.role_changed',
    summary: `changed a member's workspace role to ${input.role}`,
    data: { userId: input.userId, role: input.role },
  });
  refreshesData();
  return { ok: true };
});

/** Admins remove members; only the owner removes admins; nobody removes the owner. */
export const removeWorkspaceMember = workspaceAction('admin', async (input: {
  workspaceId: string;
  userId: string;
}, { userId, membership }): Promise<WorkspaceActionResult> => {
  if (input.userId === userId) {
    return fail(m.auth_ws_use_leave());
  }

  const workspaceId = membership.workspaceId;
  const [target] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userId, typeof input.userId === 'string' ? input.userId : ''),
      ),
    )
    .limit(1);
  if (!target) return fail(m.auth_member_not_found());
  if (target.role === 'owner') return fail(m.auth_ws_owner_cant_remove());
  if (target.role === 'admin' && membership.role !== 'owner') return FORBIDDEN;

  const revoked = await revokeWorkspaceMembership(workspaceId, input.userId);
  if (!revoked) return fail(m.auth_ws_owner_cant_remove());
  await recordWorkspaceEvent(workspaceId, {
    actorId: userId,
    type: 'workspace.member_removed',
    summary: 'removed a member from the workspace',
    data: { userId: input.userId },
  });
  refreshesData();
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Accepting an emailed workspace invitation (/invite/workspace/[token])
// ---------------------------------------------------------------------------

export type AcceptWorkspaceInviteState = {
  error?: typeof NOT_AUTHENTICATED.error | 'invalid' | 'wrong-account';
};

export async function acceptWorkspaceInvite(
  _prev: AcceptWorkspaceInviteState,
  formData: FormData,
): Promise<AcceptWorkspaceInviteState> {
  const session = await getSession();
  if (!session?.user) return { error: NOT_AUTHENTICATED.error };

  const invite = await getPendingWorkspaceInvite(
    ((formData.get('token') as string | null) ?? '').trim(),
  );
  if (!invite) return { error: 'invalid' };
  if (invite.email.toLowerCase() !== session.user.email.toLowerCase()) {
    return { error: 'wrong-account' };
  }

  const [workspace] = await db
    .select({ slug: workspaces.slug })
    .from(workspaces)
    .where(eq(workspaces.id, invite.workspaceId))
    .limit(1);
  if (!workspace) return { error: 'invalid' };

  // Claim first so the link is single use: of two concurrent accepts (or a
  // revoke racing an accept) exactly one UPDATE matches.
  const now = new Date();
  const claimed = await db
    .update(workspaceInvitations)
    .set({ acceptedAt: now })
    .where(
      and(
        eq(workspaceInvitations.id, invite.id),
        isNull(workspaceInvitations.acceptedAt),
        gt(workspaceInvitations.expiresAt, now),
      ),
    )
    .returning({ id: workspaceInvitations.id });
  if (claimed.length === 0) return { error: 'invalid' };

  try {
    // Existing members keep their role (the unique pair makes this a no-op).
    await db
      .insert(workspaceMembers)
      .values({
        id: crypto.randomUUID(),
        workspaceId: invite.workspaceId,
        userId: session.user.id,
        role: invite.role,
        createdAt: now,
      })
      .onConflictDoNothing();
  } catch (err) {
    // Give the invitation back so the person can retry.
    await db
      .update(workspaceInvitations)
      .set({ acceptedAt: null })
      .where(eq(workspaceInvitations.id, invite.id));
    throw err;
  }

  await recordWorkspaceEvent(invite.workspaceId, {
    actorId: session.user.id,
    type: 'workspace.member_joined',
    summary: `joined the workspace as ${invite.role}`,
    data: { userId: session.user.id, role: invite.role },
  });
  refreshesData();
  redirect(`/dashboard/workspaces/${workspace.slug}`);
}
