import { workspaceRoleAllows } from '@/lib/workspace-types';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
  const workspace = (await parent()).workspaces.find(w => w.slug === params.slug);
  if (!workspace || !workspaceRoleAllows(workspace.role, 'admin')) error(404, 'Not found');
  return { workspace };
};
