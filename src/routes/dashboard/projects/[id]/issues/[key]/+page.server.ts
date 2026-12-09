// Issue permalink — the stable, shareable URL for one issue (notifications,
// Slack, emails, search and "Copy link" all point here). The project layout
// also 404s non-members; this page checks membership itself (getProjectData is
// memoized per request) so its own "Issue not found" stays the 404 message.

import { error, redirect } from '@sveltejs/kit';

import { issuePath } from '@/lib/issue-links';
import { getProjectData } from '@/lib/project-data';
import { requireUser } from '@/lib/session';
import { getIssueByKey, getProjectIssues, parseIssueKey } from '@/lib/tickets';
import type { PageServerLoad } from './$types';

/** "app-12" → 12. The prefix isn't checked: renamed project keys keep resolving. */
function parseKeyNumber(raw: string): number | null {
  try {
    return parseIssueKey(decodeURIComponent(raw))?.number ?? null;
  } catch {
    return null;
  }
}

export const load: PageServerLoad = async ({ params }) => {
  const { id, key } = params;
  const { id: userId } = await requireUser();
  const number = parseKeyNumber(key);
  if (number === null) error(404, 'Issue not found');

  // Run project metadata and active issues in parallel (both membership-gated
  // in SQL). Most views hit an active issue already in projectIssues; fall back
  // to getIssueByKey only for archived, trashed, or moved-issue keys.
  const [projectData, projectIssues] = await Promise.all([
    getProjectData(id, userId),
    getProjectIssues(id, userId),
  ]);
  if (!projectData) error(404, 'Issue not found');

  const issue =
    projectIssues.find((item) => item.number === number) ?? (await getIssueByKey(id, number, userId));
  if (!issue) error(404, 'Issue not found');

  // Lowercase keys, keys from before a project-key rename and issues moved to
  // another project all redirect to the canonical URL.
  if (issue.projectId !== id || key !== issue.key) {
    redirect(303, issuePath(issue.projectId, issue.key));
  }

  return { issue, projectIssues };
};
