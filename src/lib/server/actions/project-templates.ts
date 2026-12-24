// Project templates: save a project's setup (states, labels, estimates,
// cycles / triage / automation settings, SLA policy, issue templates) and reuse
// it when creating projects. Saving needs project admin; a template is private
// to its owner unless shared with a workspace the owner belongs to, whose
// members may then use (not edit) it. Only the owner edits or deletes.

import { m } from '@/lib/i18n';
import { and, eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { projectTemplates } from '@/db/schema';
import { projectAction, userAction } from '@/lib/action-auth';
import {
  readProjectTemplates,
  snapshotProject,
  type ProjectTemplateRow,
} from '@/lib/project-templates';
import {
  fail,
  NOT_AUTHENTICATED,
  optionalText,
  refreshesData,
  refuse,
  requiredText,
  type ActionResult,
} from '@/lib/server/action-kit';
import { getSession } from '@/lib/session';
import { getWorkspaceMembership } from '@/lib/workspace-access';

export type { ProjectTemplateRow };

type Field = 'name' | 'description' | 'workspaceId' | 'projectId';
export type ProjectTemplateResult = ActionResult<{ template?: ProjectTemplateRow }, Field>;

const NAME_MAX = 60;
const DESCRIPTION_MAX = 500;
const notFound = () => refuse(m.projects_err_template_not_found());

/** What create and update both write. */
async function readFields(input: { name: string; description?: string; workspaceId?: string | null }, userId: string) {
  return {
    name: requiredText(input.name, 'name', NAME_MAX),
    description: optionalText(input.description, 'description', DESCRIPTION_MAX),
    workspaceId: await readWorkspace(input.workspaceId, userId),
  };
}

/** null = private; otherwise the viewer must belong to the workspace. */
async function readWorkspace(workspaceId: unknown, userId: string): Promise<string | null> {
  if (workspaceId === null || workspaceId === undefined || workspaceId === '') return null;
  if (typeof workspaceId !== 'string') refuse(m.projects_err_invalid_workspace(), 'workspaceId');
  const membership = await getWorkspaceMembership(workspaceId, userId);
  if (membership?.workspaceId !== workspaceId) refuse(m.projects_err_not_in_workspace(), 'workspaceId');
  return workspaceId;
}

/** Templates the viewer can use (own + shared with their workspaces). */
export async function listProjectTemplates(): Promise<
  ActionResult<{ templates: ProjectTemplateRow[] }>
> {
  const session = await getSession();
  if (!session?.user) return NOT_AUTHENTICATED;
  return { ok: true, templates: await readProjectTemplates(session.user.id) };
}

const MANAGED = { level: 'admin', forbidden: () => refuse(m.projects_err_need_project_admin(), 'projectId') } as const;

export const createProjectTemplate = projectAction(MANAGED, async (input: {
  projectId: string;
  name: string;
  description?: string;
  workspaceId?: string | null;
}, { userId }): Promise<ProjectTemplateResult> => {
  const fields = await readFields(input, userId);

  const config = await snapshotProject(input.projectId);
  if (!config) return fail(m.projects_err_project_not_found(), 'projectId');

  const id = crypto.randomUUID();
  const now = new Date();
  await db.insert(projectTemplates).values({
    id,
    ownerId: userId,
    ...fields,
    config: config as unknown as Record<string, unknown>,
    createdAt: now,
    updatedAt: now,
  });
  refreshesData();
  const [template] = await readProjectTemplates(userId, id);
  return { ok: true, template };
});

export const updateProjectTemplate = userAction(async (input: {
  id: string;
  name: string;
  description?: string;
  workspaceId?: string | null;
}, { userId }): Promise<ProjectTemplateResult> => {
  if (typeof input?.id !== 'string' || !input.id) return notFound();
  const fields = await readFields(input, userId);

  const updated = await db
    .update(projectTemplates)
    .set({ ...fields, updatedAt: new Date() })
    .where(and(eq(projectTemplates.id, input.id), eq(projectTemplates.ownerId, userId)))
    .returning({ id: projectTemplates.id });
  if (updated.length === 0) return notFound();
  refreshesData();
  const [template] = await readProjectTemplates(userId, input.id);
  return { ok: true, template };
});

export const deleteProjectTemplate = userAction(async (
  input: { id: string },
  { userId },
): Promise<ProjectTemplateResult> => {
  if (typeof input?.id !== 'string' || !input.id) return notFound();
  const deleted = await db
    .delete(projectTemplates)
    .where(and(eq(projectTemplates.id, input.id), eq(projectTemplates.ownerId, userId)))
    .returning({ id: projectTemplates.id });
  if (deleted.length === 0) return notFound();
  refreshesData();
  return { ok: true };
});
