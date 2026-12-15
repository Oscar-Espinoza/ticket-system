import { projectHref } from '@/lib/components/app-shell/routes';
import { m } from '@/lib/i18n';

interface BranchAccess {
  projectId: string;
  canWrite: boolean;
  admin: boolean;
  hasRepository: boolean;
  /** Undefined until the viewer lookup completes. */
  connected?: boolean;
}

// The branch menu and its command-palette entry must agree on the next step.
export function branchSetup({ projectId, canWrite, admin, hasRepository, connected }: BranchAccess) {
  if (!canWrite || (!hasRepository && !admin)) {
    return {
      label: m.common_find_admin(),
      reason: !canWrite ? m.common_gh_edit() : m.common_gh_project(),
      href: projectHref(projectId, 'settings/members#roster'),
    };
  }
  if (!hasRepository && connected === undefined) {
    return { label: m.common_gh_settings(), href: projectHref(projectId, 'settings/github') };
  }
  if (!hasRepository || connected === false) {
    return {
      label: connected ? m.issues_github_connect_repo() : m.issues_github_connect_account(),
      href: projectHref(projectId, connected ? 'settings/github#github-repo' : 'settings/github#github-account'),
    };
  }
  return null;
}
