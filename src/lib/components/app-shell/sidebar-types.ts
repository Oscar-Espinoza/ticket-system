export interface SidebarProject {
  id: string;
  name: string;
  ticketKey: string;
  /** Parent team (sub-teams); nested under it when the viewer has both. */
  workspaceId?: string | null;
  parentId?: string | null;
}

export interface SidebarWorkspace {
  id: string;
  slug: string;
  branding: import('@/lib/branding').Brand | null;
  role: import('@/lib/workspace-types').WorkspaceRole;
  name: string;
}
