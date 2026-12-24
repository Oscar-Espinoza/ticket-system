// Issue templates (per project). Anyone who can read the project can list them;
// writers (members and up) manage them — same bar as creating issues.

import { and, eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { issueTemplates } from '@/db/schema';
import { authorizeProjectAction, projectAction } from '@/lib/action-auth';
import { DESCRIPTION_MAX, TITLE_MAX } from '@/lib/issue-service';
import {
  optionalText,
  refreshesData,
  refuse,
  requiredText,
  type ActionResult,
} from '@/lib/server/action-kit';
import { TEMPLATE_FIELDS, sanitizeIssueDefaults } from '@/lib/issue-defaults';
import {
  issueTemplateColumns,
  readIssueTemplates,
  toIssueTemplate,
  type IssueTemplate,
} from '@/lib/issue-templates';
import { m } from '@/lib/i18n';

export type { IssueTemplate };

export type TemplateResult = ActionResult<{ template: IssueTemplate }, 'name' | 'title' | 'description'>;

const NAME_MAX = 60;

const notFound = () => refuse(m.issues_err_template_not_found());

/** What create and update both write. */
async function readFields(input: { projectId: string; name: string; title?: string; description?: string; data?: unknown }) {
  return {
    name: requiredText(input.name, 'name', NAME_MAX),
    title: optionalText(input.title, 'title', TITLE_MAX) ?? '',
    description: optionalText(input.description, 'description', DESCRIPTION_MAX),
    data: await sanitizeIssueDefaults(input.projectId, input.data, TEMPLATE_FIELDS),
  };
}

export async function listTemplates(
  projectId: string,
): Promise<ActionResult<{ templates: IssueTemplate[] }>> {
  const authz = await authorizeProjectAction(projectId, 'read');
  if (!authz.ok) return authz;
  return { ok: true, templates: await readIssueTemplates(projectId) };
}

export const createTemplate = projectAction('write', async (input: {
  projectId: string;
  name: string;
  title?: string;
  description?: string;
  data?: unknown;
}, { userId }): Promise<TemplateResult> => {
  const fields = await readFields(input);
  const now = new Date();
  const [row] = await db
    .insert(issueTemplates)
    .values({
      id: crypto.randomUUID(),
      projectId: input.projectId,
      ...fields,
      createdById: userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning(issueTemplateColumns);
  refreshesData();
  return { ok: true, template: toIssueTemplate(row) };
});

export const updateTemplate = projectAction('write', async (input: {
  projectId: string;
  id: string;
  name: string;
  title?: string;
  description?: string;
  data?: unknown;
}): Promise<TemplateResult> => {
  if (typeof input.id !== 'string') return notFound();
  const fields = await readFields(input);
  const [row] = await db
    .update(issueTemplates)
    .set({
      ...fields,
      updatedAt: new Date(),
    })
    .where(and(eq(issueTemplates.id, input.id), eq(issueTemplates.projectId, input.projectId)))
    .returning(issueTemplateColumns);
  if (!row) return notFound();
  refreshesData();
  return { ok: true, template: toIssueTemplate(row) };
});

export const deleteTemplate = projectAction('write', async (input: {
  projectId: string;
  id: string;
}): Promise<ActionResult> => {
  if (typeof input.id !== 'string') return notFound();
  const deleted = await db
    .delete(issueTemplates)
    .where(and(eq(issueTemplates.id, input.id), eq(issueTemplates.projectId, input.projectId)))
    .returning({ id: issueTemplates.id });
  if (deleted.length === 0) return notFound();
  refreshesData();
  return { ok: true };
});
