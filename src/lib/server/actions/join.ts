// joinProject — accept an invitation by token (explicit POST from
// JoinProjectButton; visiting /invite/[token] is read-only).
//
//   - Valid token = not expired AND not yet accepted. Unknown / expired /
//     used tokens all get the same answer (no project info leaked).
//   - Shareable link (email null): reusable, joins as member.
//   - Email invitation: the signed-in email must match (case-insensitive),
//     else the wrong-account answer. It is single use: the row is claimed
//     with a conditional UPDATE … WHERE accepted_at IS NULL before the member
//     insert, so two concurrent accepts can't both succeed. The member joins
//     with the invitation's role; an existing member keeps theirs.
//   - Existing membership → idempotent success; 23505 is the race backstop.
//   - redirect() stays outside every try/catch (it throws).

import { redirect } from '@/lib/kit/request';
import { and, eq, gt, isNull } from 'drizzle-orm';

import { userAction } from '@/lib/action-auth';
import { db } from '@/lib/db';
import { isUniqueViolation } from '@/lib/db-errors';
import { fail, refreshesData, trimmed, type ActionResult } from '@/lib/server/action-kit';
import { m } from '@/lib/i18n';
import { invitations, projectMembers } from '@/db/schema';

export const joinProject = userAction(async (
  { token }: { token: string },
  { userId, user },
): Promise<ActionResult> => {
  const now = new Date();
  const [invitation] = await db
    .select({
      id: invitations.id,
      projectId: invitations.projectId,
      email: invitations.email,
      role: invitations.role,
    })
    .from(invitations)
    .where(
      and(
        eq(invitations.token, trimmed(token)),
        gt(invitations.expiresAt, now),
        isNull(invitations.acceptedAt),
      ),
    )
    .limit(1);
  if (!invitation) return fail(m.projects_join_error_invalid());

  const { projectId } = invitation;
  const isEmailInvite = invitation.email !== null;

  if (isEmailInvite && invitation.email!.toLowerCase() !== user.email.toLowerCase()) {
    return fail(m.projects_join_error_wrong_account());
  }

  const [existing] = await db
    .select({ id: projectMembers.id })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .limit(1);

  if (isEmailInvite) {
    const claimed = await db
      .update(invitations)
      .set({ acceptedAt: now })
      .where(and(eq(invitations.id, invitation.id), isNull(invitations.acceptedAt)))
      .returning({ id: invitations.id });
    // Someone (this user in another tab) accepted it a moment ago.
    if (claimed.length === 0 && !existing) return fail(m.projects_join_error_invalid());
  }

  if (!existing) {
    try {
      await db.insert(projectMembers).values({
        id: crypto.randomUUID(),
        projectId,
        userId,
        role: isEmailInvite ? invitation.role : 'member',
        createdAt: now,
      });
    } catch (err: unknown) {
      if (!isUniqueViolation(err)) {
        // Give the invitation back so the person can retry.
        if (isEmailInvite) {
          await db
            .update(invitations)
            .set({ acceptedAt: null })
            .where(eq(invitations.id, invitation.id));
        }
        throw err;
      }
      // 23505: a concurrent submit already inserted the row — treat as joined.
    }
  }

  refreshesData();
  redirect(`/dashboard/projects/${projectId}`);
});
