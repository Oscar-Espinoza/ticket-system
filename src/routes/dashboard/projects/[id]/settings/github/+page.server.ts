// Settings → GitHub: connect the viewer's GitHub account (elevated scopes),
// pick the project's repository, webhook status and PR automations.
// Membership is checked here; every action re-checks the admin role.

import { loadGithubIdentity } from '@/lib/components/github/account.server';
import { error } from '@sveltejs/kit';

import { webhookUrl } from '@/lib/github/webhooks';
import { getGithubSettings } from '@/lib/project-settings-read';
import { isUnreachableUrl } from '@/lib/vcs/webhook-url';
import { roleAllows } from '@/lib/roles';
import { loadViewerProject } from '../../project-load';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
  const { id } = params;
  const { user, project: membership } = await loadViewerProject(id);

  const [project, identity] = await Promise.all([
    getGithubSettings(id),
    loadGithubIdentity(user.id, url),
  ]);
  if (!project) error(404, 'Not found');

  const target = webhookUrl();

  return {
    projectId: id,
    canEdit: roleAllows(membership.role, 'admin'),
    ...identity,
    repo: project.repo,
    webhookRegistered: !!project.webhookId,
    connectedByName: project.connectedByName,
    webhookUrl: target,
    webhookUnreachable: isUnreachableUrl(target),
    prOpenStateId: project.prOpenStateId,
    prMergeStateId: project.prMergeStateId,
  };
};
