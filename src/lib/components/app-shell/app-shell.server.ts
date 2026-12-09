// The data the app shell renders (sidebar projects, favorites, workspaces,
// inbox badge), resolved once by src/routes/dashboard/+layout.server.ts and
// passed to <AppShell> as props.

import { getSidebarProjects } from '@/lib/components/project-list.server';
import { getSidebarFavorites } from '@/lib/favorites';
import { countUnreadNotifications } from '@/lib/notifications/inbox';
import { getUserWorkspaces } from '@/lib/workspace-access';

import type { SidebarProject, SidebarWorkspace } from './sidebar-types';

export async function loadAppShellData(userId: string) {
  // Lean sidebar query (no ticket count aggregation); memoized per request.
  const [projects, favorites, workspaces] = await Promise.all([
    getSidebarProjects(userId),
    // Slot owners: favorites (access re-checked in SQL) and workspaces.
    getSidebarFavorites(userId),
    getUserWorkspaces(userId),
  ]);

  // Inbox badge: streamed (not awaited) so the count query never holds up the shell.
  const inboxCount = countUnreadNotifications(userId).catch((err) => {
    console.error('[inbox] unread count failed', err);
    return 0;
  });

  return {
    projects: projects.map(
      (p): SidebarProject => ({ id: p.id, name: p.name, ticketKey: p.ticketKey, parentId: p.parentId }),
    ),
    favorites,
    workspaces: workspaces.map((w): SidebarWorkspace => ({ id: w.id, slug: w.slug, name: w.name })),
    inboxCount,
  };
}
