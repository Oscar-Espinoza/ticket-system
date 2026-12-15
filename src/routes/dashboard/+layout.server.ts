// Dashboard layout: signed-out requests are turned away by the guard in
// src/hooks.server.ts (data requests included); requireSession is the typed
// read behind it. The shell data (projects, favorites, workspaces, inbox
// count) is loaded here for every dashboard page.

import { loadAppShellData } from '@/lib/components/app-shell/app-shell.server';
import { emailVerificationAvailable } from '@/lib/email-verification';
import { CLAIM_NOTICE_SESSION_AGE_MS, takeClaimNotice } from '@/lib/server/account-claim';
import { requireSession } from '@/lib/session';
import type { LayoutServerLoad } from './$types';

// A claim notice is written before the new session is created and consumed on
// its first dashboard load; once checked for a session id, later page loads in
// that same session don't need to run a DELETE on the verification table.
const checkedClaimNoticeSessions = new Set<string>();
const MAX_CHECKED_SESSIONS = 2000;

export const load: LayoutServerLoad = async () => {
  const { user, session } = await requireSession();
  const { id, email, name, image, emailVerified } = user;
  // "Your account was secured" (an unverified account claimed by a reset or
  // a first SSO sign-in): shown once, on the first page of a new session.
  const fresh =
    !checkedClaimNoticeSessions.has(session.id) &&
    Date.now() - new Date(session.createdAt).getTime() < CLAIM_NOTICE_SESSION_AGE_MS;
  const [shell, claimNotice] = await Promise.all([
    loadAppShellData(id),
    fresh
      ? takeClaimNotice(id).then((notice) => {
          if (checkedClaimNoticeSessions.size >= MAX_CHECKED_SESSIONS) checkedClaimNoticeSessions.clear();
          checkedClaimNoticeSessions.add(session.id);
          return notice;
        })
      : Promise.resolve(null),
  ]);

  return {
    user: { id, email, name, image: image ?? null },
    // The "verify your email" banner: only when the server can send the email.
    unverifiedEmail: !emailVerified && emailVerificationAvailable() ? email : null,
    claimNotice,
    ...shell,
    // Keep identity separate from page-specific projects and Slack workspaces.
    shellIdentity: { projects: shell.projects, workspaces: shell.workspaces },
  };
};
