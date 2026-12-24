// Saved view mutations. Creating needs read access to the project (guests can
// keep personal views); sharing with the project needs write access. Only the
// owner edits or deletes a view, and only while still a project member.

import { and, eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { favorites, savedViews } from '@/db/schema';
import { authorizeProjectAction, userAction } from '@/lib/action-auth';
import { fail, refreshesData, refuse, sentFields, type ActionResult } from '@/lib/server/action-kit';
import { clippedText } from '@/lib/text';
import { m } from '@/lib/i18n';

export type ViewActionResult = ActionResult<{ id: string; projectId: string }>;

const MAX_JSON = 16_000;
const MAX_NAME = 80;
const MAX_DESCRIPTION = 500;

type Json = Record<string, unknown>;

function isPlainJson(value: unknown): value is Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  try {
    return JSON.stringify(value).length <= MAX_JSON;
  } catch {
    return false;
  }
}

export async function createView(input: {
  projectId: string;
  name: string;
  description?: string | null;
  shared?: boolean;
  filters: Json;
  display: Json;
}): Promise<ViewActionResult> {
  const authz = await authorizeProjectAction(input?.projectId, input?.shared ? 'write' : 'read');
  if (!authz.ok) {
    return fail(
      authz.error === 'Forbidden' && input?.shared
        ? m.issues_err_view_share()
        : authz.error,
    );
  }
  const name = clippedText(input.name, MAX_NAME);
  if (!name) return fail(m.issues_err_view_name());
  if (!isPlainJson(input.filters) || !isPlainJson(input.display)) {
    return fail(m.issues_err_view_settings());
  }

  const now = new Date();
  const id = crypto.randomUUID();
  await db.insert(savedViews).values({
    id,
    ownerId: authz.userId,
    projectId: input.projectId,
    name,
    description: clippedText(input.description, MAX_DESCRIPTION),
    filters: input.filters,
    display: input.display,
    shared: input.shared === true,
    createdAt: now,
    updatedAt: now,
  });
  refreshesData();
  return { ok: true, id, projectId: input.projectId };
}

/** The view, when the caller owns it and still has `level` on its project. */
async function ownView(id: unknown, level: 'read' | 'write') {
  if (typeof id !== 'string' || !id) refuse(m.issues_err_view_not_found());
  const [view] = await db
    .select({ id: savedViews.id, ownerId: savedViews.ownerId, projectId: savedViews.projectId })
    .from(savedViews)
    .where(eq(savedViews.id, id))
    .limit(1);
  if (!view?.projectId) return refuse(m.issues_err_view_not_found());
  const authz = await authorizeProjectAction(view.projectId, level);
  // Don't reveal views of projects the caller can't see.
  if (!authz.ok) return refuse(authz.error === 'Forbidden' ? m.issues_err_view_not_found() : authz.error);
  return view.ownerId === authz.userId ? { ...view, projectId: view.projectId } : refuse(m.issues_err_view_owner());
}

export const updateView = userAction(async (input: {
  id: string;
  name?: string;
  description?: string | null;
  shared?: boolean;
  filters?: Json;
  display?: Json;
}): Promise<ViewActionResult> => {
  const { id, ownerId, projectId } = await ownView(input?.id, input?.shared ? 'write' : 'read');
  const plainJson = (value: unknown) => (isPlainJson(value) ? value : refuse(m.issues_err_view_settings()));
  const changes = await sentFields(input, {
    name: (value) => clippedText(value, MAX_NAME) ?? refuse(m.issues_err_view_name()),
    description: (value) => clippedText(value, MAX_DESCRIPTION),
    shared: (value) => value === true,
    filters: plainJson,
    display: plainJson,
  });

  await db
    .update(savedViews)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(savedViews.id, id), eq(savedViews.ownerId, ownerId)));
  refreshesData();
  return { ok: true, id, projectId };
});

export const deleteView = userAction(async (input: { id: string }): Promise<ViewActionResult> => {
  const { id, ownerId, projectId } = await ownView(input?.id, 'read');
  await db.batch([
    db.delete(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.ownerId, ownerId))),
    // Everyone's stars on it would otherwise linger (the sidebar skips them anyway).
    db.delete(favorites).where(and(eq(favorites.targetType, 'view'), eq(favorites.targetId, id))),
  ]);
  refreshesData();
  return { ok: true, id, projectId };
});
