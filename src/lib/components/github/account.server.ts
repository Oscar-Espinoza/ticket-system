import { getGithubAccount, githubMessage, type GithubAccountStatus } from '@/lib/github/client';
import { githubOAuthConfigured } from '@/lib/github/oauth-config';
import { m } from '@/lib/i18n';
import { lazyLabels } from '@/lib/lazy-labels';

// Better Auth redirects back with ?error=<code> when linking fails.
const LINK_ERRORS: Record<string, string> = lazyLabels({
  account_already_linked_to_different_user: m.shared_gh_link_other_user,
  unable_to_link_account: m.shared_gh_link_unverified,
  access_denied: m.shared_gh_link_denied,
});

export async function loadGithubIdentity(userId: string, url: URL) {
  const errorCode = url.searchParams.get('error');
  const account = await getGithubAccount(userId).catch((err): GithubAccountStatus | { status: 'error' } => {
    console.error('[github] account lookup failed', githubMessage(err));
    return { status: 'error' };
  });
  return {
    account,
    oauthConfigured: githubOAuthConfigured(),
    linkError: errorCode
      ? Object.hasOwn(LINK_ERRORS, errorCode)
        ? LINK_ERRORS[errorCode]
        : m.shared_gh_link_failed({ code: errorCode })
      : null,
  };
}
