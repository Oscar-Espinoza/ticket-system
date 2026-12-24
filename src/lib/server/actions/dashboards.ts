// Dashboard mutations. Anyone signed in can keep personal cross-project
// dashboards; a project-scoped one needs membership (read), sharing it with
// the project needs write access. Only the owner edits or deletes; anyone who
// can see a dashboard can duplicate it into their own.

import { and, eq, inArray } from 'drizzle-orm';

import { db } from '@/lib/db';
import { m } from '@/lib/i18n';
import { dashboards, projectMembers } from '@/db/schema';
import {
  MAX_WIDGETS,
  normalizeWidgets,
  starterWidgets,
  type Widget,
} from '@/lib/widget-model';
import { authorizeProjectAction, userAction } from '@/lib/action-auth';
import { getDashboardForViewer } from '@/lib/dashboards';
import {
  answer,
  fail,
  NOT_AUTHENTICATED,
  refreshesData,
  refuse,
  sentFields,
  type ActionResult,
} from '@/lib/server/action-kit';
import { sessionUserId } from '@/lib/session';
import { clippedText } from '@/lib/text';

export type DashboardActionResult = ActionResult<{ id: string }>;

const MAX_NAME = 80;
const MAX_DESCRIPTION = 500;
const MAX_JSON = 32_000;

/**
 * Normalised widgets whose project references stay inside the dashboard's
 * scope: its project, or (cross-project) projects the owner belongs to.
 */
async function validWidgets(
  raw: unknown,
  scopeProjectId: string | null,
  userId: string,
): Promise<Widget[]> {
  if (!Array.isArray(raw) || raw.length > MAX_WIDGETS) {
    refuse(m.editor_dash_max_widgets({ max: MAX_WIDGETS }));
  }
  let size = 0;
  try {
    size = JSON.stringify(raw).length;
  } catch {
    refuse(m.editor_err_invalid_widgets());
  }
  if (size > MAX_JSON) refuse(m.editor_err_widgets_too_large());

  const widgets = normalizeWidgets(raw);
  const referenced = [...new Set(widgets.map((w) => w.config.projectId).filter((id): id is string => !!id))];
  if (scopeProjectId) {
    // Inside a project dashboard every widget uses that project.
    for (const widget of widgets) widget.config.projectId = null;
  } else if (referenced.length) {
    const rows = await db
      .select({ projectId: projectMembers.projectId })
      .from(projectMembers)
      .where(and(eq(projectMembers.userId, userId), inArray(projectMembers.projectId, referenced)));
    const allowed = new Set(rows.map((r) => r.projectId));
    if (referenced.some((id) => !allowed.has(id))) refuse(m.editor_err_widget_project());
  }
  return widgets;
}

export async function createDashboard(input: {
  name: string;
  description?: string | null;
  projectId?: string | null;
}): Promise<DashboardActionResult> {
  const projectId = input?.projectId || null;
  let userId: string | null;
  if (projectId) {
    const authz = await authorizeProjectAction(projectId, 'read');
    if (!authz.ok) return authz;
    userId = authz.userId;
  } else {
    userId = await sessionUserId();
    if (!userId) return NOT_AUTHENTICATED;
  }
  const name = clippedText(input?.name, MAX_NAME);
  if (!name) return fail(m.editor_err_dash_name());

  const now = new Date();
  const id = crypto.randomUUID();
  await db.insert(dashboards).values({
    id,
    ownerId: userId,
    projectId,
    name,
    description: clippedText(input?.description, MAX_DESCRIPTION),
    shared: false,
    widgets: starterWidgets() as unknown as Record<string, unknown>[],
    createdAt: now,
    updatedAt: now,
  });
  refreshesData();
  return { ok: true, id };
}

/** The dashboard, when the caller owns it (and can still see it). */
async function ownDashboard(id: unknown, userId: string) {
  const dashboard = typeof id === 'string' && id ? await getDashboardForViewer(id, userId) : null;
  if (!dashboard) return refuse(m.editor_err_dash_not_found());
  return dashboard.ownerId === userId ? dashboard : refuse(m.editor_err_dash_owner_only());
}

export const updateDashboard = userAction(async (input: {
  id: string;
  name?: string;
  description?: string | null;
  shared?: boolean;
  widgets?: unknown;
}, { userId }): Promise<DashboardActionResult> => {
  const dashboard = await ownDashboard(input?.id, userId);
  const { widgets, ...changes } = await sentFields(input, {
    name: (value) => clippedText(value, MAX_NAME) ?? refuse(m.editor_err_dash_name()),
    description: (value) => clippedText(value, MAX_DESCRIPTION),
    shared: async (value) => {
      if (value !== true) return false;
      if (!dashboard.projectId) refuse(m.editor_err_dash_project_only());
      const authz = await authorizeProjectAction(dashboard.projectId, 'write');
      return authz.ok || refuse(m.editor_err_dash_share_denied());
    },
    widgets: (value) => validWidgets(value, dashboard.projectId, userId),
  });

  await db
    .update(dashboards)
    .set({ ...changes, widgets: widgets as Record<string, unknown>[] | undefined, updatedAt: new Date() })
    .where(and(eq(dashboards.id, dashboard.id), eq(dashboards.ownerId, userId)));
  refreshesData();
  return { ok: true, id: dashboard.id };
});

export const deleteDashboard = userAction(async (input: { id: string }, { userId }): Promise<DashboardActionResult> => {
  const { id } = await ownDashboard(input?.id, userId);
  await db.delete(dashboards).where(and(eq(dashboards.id, id), eq(dashboards.ownerId, userId)));
  refreshesData();
  return { ok: true, id };
});

/** A private copy for the caller (any dashboard they can see). */
export const duplicateDashboard = userAction(async (
  input: { id: string },
  { userId },
): Promise<DashboardActionResult> => {
  if (typeof input?.id !== 'string' || !input.id) return fail(m.editor_err_dash_not_found());
  const source = await getDashboardForViewer(input.id, userId);
  if (!source) return fail(m.editor_err_dash_not_found());

  // A copied cross-project dashboard may point at projects the caller isn't in.
  const valid = await answer<ActionResult<{ widgets: Widget[] }>>(async () => ({
    ok: true,
    widgets: await validWidgets(source.widgets, source.projectId, userId),
  }));
  const widgets = valid.ok
    ? valid.widgets
    : source.widgets.map((w) => ({ ...w, config: { ...w.config, projectId: null } }));

  const now = new Date();
  const id = crypto.randomUUID();
  await db.insert(dashboards).values({
    id,
    ownerId: userId,
    projectId: source.projectId,
    name: `${source.name} (copy)`.slice(0, MAX_NAME),
    description: source.description,
    shared: false,
    widgets: normalizeWidgets(widgets) as unknown as Record<string, unknown>[],
    createdAt: now,
    updatedAt: now,
  });
  refreshesData();
  return { ok: true, id };
});
