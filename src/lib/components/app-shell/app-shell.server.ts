// The data the app shell renders (sidebar projects, favorites, workspaces,
// inbox badge), resolved once by src/routes/dashboard/+layout.server.ts and
// passed to <AppShell> as props.

import { eq, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { favorites, notifications, projectMembers, projects, users, workspaceMembers, workspaces } from '@/db/schema';
import { getSidebarFavorites } from '@/lib/favorites';

import type { SidebarProject, SidebarWorkspace } from './sidebar-types';

export async function loadAppShellData(userId: string) {
  // Single prepared query for sidebar projects, workspaces, unread inbox count,
  // and whether any favorites exist (skipping the 7-table favorites hydration
  // completely for users without favorites).
  const [row] = await db
    .select({
      projects: sql<SidebarProject[]>`coalesce((
        select json_agg(json_build_object(
          'id', p.id,
          'name', p.name,
          'ticketKey', p.ticket_key,
          'parentId', p.parent_id,
          'workspaceId', p.workspace_id
        ) order by p.created_at desc)
        from ${projectMembers} pm
        inner join ${projects} p on p.id = pm.project_id
        where pm.user_id = "user"."id"
      ), '[]'::json)`,
      workspaces: sql<SidebarWorkspace[]>`coalesce((
        select json_agg(json_build_object(
          'id', w.id,
          'slug', w.slug,
          'name', w.name,
          'branding', w.branding,
          'role', wm.role
        ) order by w.name asc)
        from ${workspaceMembers} wm
        inner join ${workspaces} w on w.id = wm.workspace_id
        where wm.user_id = "user"."id"
      ), '[]'::json)`,
      hasFavorites: sql<boolean>`exists(select 1 from ${favorites} f where f.user_id = "user"."id")`,
      inboxCount: sql<number>`(
        select count(*)::int from ${notifications} n
        where n.user_id = "user"."id"
          and n.read_at is null
          and n.archived_at is null
          and (n.snoozed_until is null or n.snoozed_until <= now())
      )`,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const favs = row?.hasFavorites ? await getSidebarFavorites(userId) : [];

  return {
    projects: Array.isArray(row?.projects) ? row.projects : [],
    favorites: favs,
    workspaces: Array.isArray(row?.workspaces) ? row.workspaces : [],
    inboxCount: Number(row?.inboxCount ?? 0),
  };
}
