// Workspace membership authorization — the workspace counterpart of
// project-access.ts. Server-only. Workspace membership grants access to the
// workspace page and its initiatives; project data still requires project
// membership (requireProjectMember).

import { randomBytes } from 'node:crypto';
import { cache } from '@/lib/kit/request';
import { and, asc, eq, gt, inArray, isNull, ne } from 'drizzle-orm';

import { db } from '@/lib/db';
import { appUrl } from '@/lib/integrations/app-url';
import { projectMembers, projects, workspaceInvitations, workspaceMembers, workspaces } from '@/db/schema';

import type { WorkspaceRole } from '@/lib/workspace-types';

export type { WorkspaceRole };

export type WorkspaceMembership = {
  workspaceId: string;
  slug: string;
  name: string;
  userId: string;
  role: WorkspaceRole;
};

/** Membership by workspace slug or id; null for non-members (enumeration-safe). */
export const getWorkspaceMembership = cache(
  async (slugOrId: string, userId: string): Promise<WorkspaceMembership | null> => {
    if (!slugOrId || !userId) return null;
    const bySlug = eq(workspaces.slug, slugOrId);
    const byId = eq(workspaces.id, slugOrId);
    for (const match of [bySlug, byId]) {
      const [row] = await db
        .select({
          workspaceId: workspaces.id,
          slug: workspaces.slug,
          name: workspaces.name,
          userId: workspaceMembers.userId,
          role: workspaceMembers.role,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(and(match, eq(workspaceMembers.userId, userId)))
        .limit(1);
      if (row) return row;
    }
    return null;
  },
);

export interface UserWorkspace {
  id: string;
  slug: string;
  name: string;
  role: WorkspaceRole;
}

/** Workspaces the user belongs to, by name. Memoized per request (sidebar + pages). */
export const getUserWorkspaces = cache(async (userId: string): Promise<UserWorkspace[]> => {
  if (!userId) return [];
  return db
    .select({
      id: workspaces.id,
      slug: workspaces.slug,
      name: workspaces.name,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(eq(workspaceMembers.userId, userId))
    .orderBy(asc(workspaces.name));
});

// ---------------------------------------------------------------------------
// Workspace email invitations (workspace_invitation rows)
// ---------------------------------------------------------------------------
// Single use, 7 days, one pending row per (workspace, email). Accepting needs
// the signed-in email to match — see acceptWorkspaceInvite.

export type WorkspaceInviteRole = Exclude<WorkspaceRole, 'owner'>;

export const WORKSPACE_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const newWorkspaceInviteToken = () => randomBytes(32).toString('base64url');

export const workspaceInviteUrl = (token: string) => `${appUrl()}/invite/workspace/${token}`;

export interface PendingWorkspaceInvite {
  id: string;
  workspaceId: string;
  workspaceName: string;
  email: string;
  role: WorkspaceInviteRole;
}

/** An unexpired, unaccepted invitation by token — null for anything else. */
export async function getPendingWorkspaceInvite(
  token: string,
): Promise<PendingWorkspaceInvite | null> {
  if (typeof token !== 'string' || !token || token.length > 128) return null;
  const [row] = await db
    .select({
      id: workspaceInvitations.id,
      workspaceId: workspaceInvitations.workspaceId,
      workspaceName: workspaces.name,
      email: workspaceInvitations.email,
      role: workspaceInvitations.role,
    })
    .from(workspaceInvitations)
    .innerJoin(workspaces, eq(workspaceInvitations.workspaceId, workspaces.id))
    .where(
      and(
        eq(workspaceInvitations.token, token),
        isNull(workspaceInvitations.acceptedAt),
        gt(workspaceInvitations.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

type BatchQuery = Parameters<typeof db.batch>[0][number];

/**
 * Remove a non-owner user from a workspace and every project belonging to it
 * in one atomic `db.batch` transaction. If the departing user owns any project
 * inside the workspace (e.g. created via `createWorkspaceProject`), ownership
 * transfers to the workspace owner so no project is left ownerless and the
 * departing user retains zero access to workspace projects.
 *
 * Project-only guests/members (who were invited directly to a project without
 * being workspace members) are never passed here and keep their project access.
 */
export async function revokeWorkspaceMembership(
  workspaceId: string,
  userId: string,
  options: { workspaceOwnerId?: string; extraStatements?: readonly BatchQuery[] } = {},
): Promise<boolean> {
  const workspaceOwnerId =
    options.workspaceOwnerId ??
    (
      await db
        .select({ ownerId: workspaces.ownerId })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1)
    )[0]?.ownerId;
  if (!workspaceOwnerId || workspaceOwnerId === userId) return false;

  const owned = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, workspaceId), eq(projects.ownerId, userId)));
  const ownedIds = owned.map((p) => p.id);
  const now = new Date();

  const workspaceProjectIds = db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.workspaceId, workspaceId));

  const ownershipTransfers: BatchQuery[] =
    ownedIds.length > 0
      ? [
          db
            .update(projects)
            .set({ ownerId: workspaceOwnerId, updatedAt: now })
            .where(and(eq(projects.workspaceId, workspaceId), inArray(projects.id, ownedIds))),
          db
            .insert(projectMembers)
            .values(
              ownedIds.map((projectId) => ({
                id: crypto.randomUUID(),
                projectId,
                userId: workspaceOwnerId,
                role: 'owner' as const,
                createdAt: now,
              })),
            )
            .onConflictDoUpdate({
              target: [projectMembers.projectId, projectMembers.userId],
              set: { role: 'owner' },
            }),
        ]
      : [];

  await db.batch([
    db
      .delete(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, userId),
          ne(workspaceMembers.role, 'owner'),
        ),
      ),
    ...ownershipTransfers,
    db
      .delete(projectMembers)
      .where(and(eq(projectMembers.userId, userId), inArray(projectMembers.projectId, workspaceProjectIds))),
    ...(options.extraStatements ?? []),
  ]);
  return true;
}
