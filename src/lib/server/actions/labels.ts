// Label mutations (write level): validate (names 1–40 chars, colors #rrggbb),
// then the labels service applies them and enforces name uniqueness per project.

import { m } from '@/lib/i18n';
import { projectAction } from '@/lib/action-auth';
import {
  createLabel as createProjectLabel,
  deleteLabel as deleteProjectLabel,
  labelNameTaken,
  updateLabel as updateProjectLabel,
} from '@/lib/labels';
import { LABEL_DESCRIPTION_MAX, LABEL_NAME_MAX } from '@/lib/label-model';
import type { IssueLabel } from '@/lib/issue-model';
import {
  descriptionOrNull,
  hexColor,
  refreshesData,
  refuse,
  requiredText,
  sentFields,
  type ActionResult,
} from '@/lib/server/action-kit';

export type LabelActionResult = ActionResult<{ label?: IssueLabel }, 'name' | 'color' | 'description'>;

const duplicate = () => refuse(m.settings_err_label_exists(), 'name');
const notFound = () => refuse(m.settings_err_label_not_found());

export const createLabel = projectAction('write', async (input: {
  projectId: string;
  name: string;
  color: string;
  description?: string | null;
}): Promise<LabelActionResult> => {
  const name = requiredText(input.name, 'name', LABEL_NAME_MAX);
  const color = hexColor(input.color);
  const description = descriptionOrNull(input.description, LABEL_DESCRIPTION_MAX);

  const created = await createProjectLabel(input.projectId, { name, color, description });
  if (!created.ok) return duplicate();
  refreshesData();
  return { ok: true, label: created.label };
});

export const updateLabel = projectAction('write', async (input: {
  projectId: string;
  id: string;
  name?: string;
  color?: string;
  description?: string | null;
}): Promise<LabelActionResult> => {
  const changes = await sentFields(input, {
    name: async (value) => {
      const name = requiredText(value, 'name', LABEL_NAME_MAX);
      return (await labelNameTaken(input.projectId, name, input.id)) ? duplicate() : name;
    },
    color: hexColor,
    description: (value) => descriptionOrNull(value, LABEL_DESCRIPTION_MAX),
  });
  if (Object.keys(changes).length === 0) return { ok: true };

  const updated = await updateProjectLabel(input.projectId, input.id, changes);
  if (!updated.ok) return updated.reason === 'duplicate' ? duplicate() : notFound();
  refreshesData();
  return { ok: true, label: updated.label };
});

/** Removes the label from every issue too (issue_label cascades). */
export const deleteLabel = projectAction('write', async (input: {
  projectId: string;
  id: string;
}): Promise<LabelActionResult> => {
  if (!(await deleteProjectLabel(input.projectId, input.id))) return notFound();
  refreshesData();
  return { ok: true };
});
