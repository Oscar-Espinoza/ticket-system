import type { SidebarProject, SidebarWorkspace } from './sidebar-types';

export function currentWorkspace(
  data: { shellIdentity?: { projects: SidebarProject[]; workspaces: SidebarWorkspace[] } },
  params: Record<string, string | undefined>,
  pathname: string,
) {
  const spaces = data.shellIdentity?.workspaces ?? [];
  if (pathname.startsWith('/dashboard/projects/')) {
    const project = data.shellIdentity?.projects?.find(p => p.id === params.id);
    return spaces.find(w => w.id === project?.workspaceId);
  }
  if (params.slug) return spaces.find(w => w.slug === params.slug);
  return spaces.length === 1 ? spaces[0] : undefined;
}
