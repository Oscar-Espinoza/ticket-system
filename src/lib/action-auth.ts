// The authorization seam for project-scoped server actions and route handlers
// that run with a browser session: session → membership → role level.
//
// Roles → levels (src/lib/roles.ts): owner/admin → admin, member → write,
// guest → read + comment. Built on requireProjectMember so the membership
// check stays in one place (project-access.ts).
//
// Session-less callers (API keys, webhooks, automations) don't use this; they
// authorize their own way and then call src/lib/issue-service.ts directly.

import { ProjectAccessError, requireProjectMember } from '@/lib/project-access';
import { roleAllows, type AccessLevel, type ProjectRole } from '@/lib/roles';
import { FORBIDDEN, NOT_AUTHENTICATED, answer, fail, type AuthFail } from '@/lib/server/action-kit';
import { getSession, type SessionUser } from '@/lib/session';

export type { AccessLevel, ProjectRole };
export { roleAllows };

export type ProjectActionAuth = { ok: true; userId: string; role: ProjectRole } | AuthFail;

export async function authorizeProjectAction(
  projectId: unknown,
  level: AccessLevel,
): Promise<ProjectActionAuth> {
  const session = await getSession();
  if (!session?.user) return NOT_AUTHENTICATED;
  // projectId is untrusted client input.
  if (typeof projectId !== 'string' || !projectId) return FORBIDDEN;

  try {
    const membership = await requireProjectMember(projectId, session.user.id);
    if (!roleAllows(membership.role, level)) return FORBIDDEN;
    return { ok: true, userId: session.user.id, role: membership.role };
  } catch (err) {
    if (err instanceof ProjectAccessError) return FORBIDDEN;
    throw err;
  }
}

/**
 * An action for whoever has `level` on `input.projectId`. Nothing in `body`
 * runs before that is checked. `forbidden` replaces the general message.
 */
export function projectAction<I extends { projectId: string }, R>(
  gate: AccessLevel | { level: AccessLevel; forbidden: () => string },
  body: (input: I, caller: { userId: string; role: ProjectRole }) => Promise<R>,
) {
  const { level, forbidden } = typeof gate === 'string' ? { level: gate, forbidden: null } : gate;
  return (input: I) =>
    answer<R>(async () => {
      const caller = await authorizeProjectAction(input?.projectId, level);
      if (caller.ok) return body(input, caller);
      return forbidden && caller.error === 'Forbidden' ? fail(forbidden()) : caller;
    });
}

/** An action for any signed-in user; the body itself must only touch what is theirs. */
export function userAction<I, R>(
  body: (input: I, caller: { userId: string; user: SessionUser; sessionId: string }) => Promise<R>,
) {
  return (input: I) =>
    answer<R>(async () => {
      const session = await getSession();
      if (!session?.user) return NOT_AUTHENTICATED;
      // A direct call can come without input; the body's own checks answer it.
      return body(input ?? ({} as I), { userId: session.user.id, user: session.user, sessionId: session.session.id });
    });
}
