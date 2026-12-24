// Epic ("project") labels: project-scoped tags for epics, separate from issue
// labels. Write level. Names are 1–40 chars, unique per project
// case-insensitively (pre-check; 23505 is the race backstop). Every write is
// scoped by projectId, and label ids assigned to an epic must be the
// project's own — ids from another project match nothing.

import { m } from '@/lib/i18n';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';

import { db } from '@/lib/db';
import { epicLabelLinks, epicLabels, epics } from '@/db/schema';
import { projectAction } from '@/lib/action-auth';
import { isUniqueViolation } from '@/lib/db-errors';
import { deleteWithEpicEvent } from '@/lib/epic-writes';
import { commitWithEvents } from '@/lib/events';
import {
  fail,
  hexColor,
  refreshesData,
  refuse,
  requiredText,
  type ActionResult,
} from '@/lib/server/action-kit';
import {
  EPIC_LABELS_MAX,
  EPIC_LABEL_NAME_MAX,
  type EpicLabelRow,
} from '@/lib/epic-model';

export type EpicLabelActionResult = ActionResult<{ label?: EpicLabelRow }, 'name' | 'color'>;

const duplicate = () => refuse(m.projects_err_label_duplicate(), 'name');
const notFound = () => refuse(m.projects_err_label_not_found());

async function nameTaken(projectId: string, name: string, exceptId?: string) {
  const [row] = await db
    .select({ id: epicLabels.id })
    .from(epicLabels)
    .where(
      and(
        eq(epicLabels.projectId, projectId),
        sql`lower(${epicLabels.name}) = lower(${name})`,
        exceptId ? ne(epicLabels.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return Boolean(row);
}

async function loadLabel(projectId: string, id: unknown) {
  if (typeof id !== 'string' || !id) return notFound();
  const [label] = await db
    .select({ id: epicLabels.id, name: epicLabels.name, color: epicLabels.color })
    .from(epicLabels)
    .where(and(eq(epicLabels.id, id), eq(epicLabels.projectId, projectId)))
    .limit(1);
  return label ?? notFound();
}

export const createEpicLabel = projectAction('write', async (input: {
  projectId: string;
  name: string;
  color: string;
}, { userId }): Promise<EpicLabelActionResult> => {
  const name = requiredText(input.name, 'name', EPIC_LABEL_NAME_MAX);
  const color = hexColor(input.color);

  if (await nameTaken(input.projectId, name)) return duplicate();
  const label: EpicLabelRow = { id: crypto.randomUUID(), name, color };
  try {
    await commitWithEvents(
      [db.insert(epicLabels).values({ ...label, projectId: input.projectId, createdAt: new Date() })],
      [
        {
          projectId: input.projectId,
          ticketId: null,
          actorId: userId,
          type: 'epic_label.created',
          data: { summary: `created epic label ${name}`, labelId: label.id, name },
        },
      ],
    );
  } catch (err) {
    if (isUniqueViolation(err)) return duplicate();
    throw err;
  }
  refreshesData();
  return { ok: true, label };
});

export const updateEpicLabel = projectAction('write', async (input: {
  projectId: string;
  id: string;
  name?: string;
  color?: string;
}, { userId }): Promise<EpicLabelActionResult> => {
  const label = await loadLabel(input.projectId, input.id);

  const changes: { name?: string; color?: string } = {};
  if (input.name !== undefined) {
    const name = requiredText(input.name, 'name', EPIC_LABEL_NAME_MAX);
    if (name !== label.name) {
      if (await nameTaken(input.projectId, name, label.id)) return duplicate();
      changes.name = name;
    }
  }
  if (input.color !== undefined) {
    const color = hexColor(input.color);
    if (color !== label.color) changes.color = color;
  }
  if (Object.keys(changes).length === 0) return { ok: true, label };

  const next = { ...label, ...changes };
  try {
    await commitWithEvents(
      [
        db
          .update(epicLabels)
          .set(changes)
          .where(and(eq(epicLabels.id, label.id), eq(epicLabels.projectId, input.projectId))),
      ],
      [
        {
          projectId: input.projectId,
          ticketId: null,
          actorId: userId,
          type: 'epic_label.updated',
          data: {
            summary: changes.name
              ? `renamed epic label ${label.name} to ${changes.name}`
              : `changed the color of epic label ${label.name}`,
            labelId: label.id,
            name: next.name,
          },
        },
      ],
    );
  } catch (err) {
    if (isUniqueViolation(err)) return duplicate();
    throw err;
  }
  refreshesData();
  return { ok: true, label: next };
});

/** Removes the label from every epic (links cascade). */
export const deleteEpicLabel = projectAction('write', async (input: {
  projectId: string;
  id: string;
}, { userId }): Promise<EpicLabelActionResult> => {
  const label = await loadLabel(input.projectId, input.id);

  const deleted = await deleteWithEpicEvent(epicLabels, label.id, {
    projectId: input.projectId,
    ticketId: null,
    actorId: userId,
    type: 'epic_label.deleted',
    data: { summary: `deleted epic label ${label.name}`, labelId: label.id, name: label.name },
  });
  if (!deleted) return notFound();
  refreshesData();
  return { ok: true };
});

/** Full replacement of the epic's labels. */
export const setEpicLabels = projectAction('write', async (input: {
  projectId: string;
  epicId: string;
  labelIds: string[];
}, { userId }): Promise<EpicLabelActionResult> => {
  const { projectId } = input;
  if (
    !Array.isArray(input.labelIds) ||
    input.labelIds.some((id) => typeof id !== 'string' || !id)
  ) {
    return fail(m.projects_err_invalid_labels());
  }
  const wanted = [...new Set(input.labelIds)];
  if (wanted.length > EPIC_LABELS_MAX) {
    return fail(m.projects_err_labels_max({ max: EPIC_LABELS_MAX }));
  }

  const epicId = typeof input.epicId === 'string' ? input.epicId : '';

  const [[epic], found, current] = await db.batch([
    db
      .select({ id: epics.id, name: epics.name })
      .from(epics)
      .where(and(eq(epics.id, epicId), eq(epics.projectId, projectId)))
      .limit(1),
    db
      .select({ id: epicLabels.id, name: epicLabels.name })
      .from(epicLabels)
      .where(
        and(
          eq(epicLabels.projectId, projectId),
          wanted.length ? inArray(epicLabels.id, wanted) : sql`false`,
        ),
      ),
    db
      .select({ labelId: epicLabelLinks.labelId, name: epicLabels.name })
      .from(epicLabelLinks)
      .innerJoin(epicLabels, eq(epicLabelLinks.labelId, epicLabels.id))
      .where(and(eq(epicLabelLinks.epicId, epicId), eq(epicLabels.projectId, projectId))),
  ]);
  if (!epic) return fail(m.projects_err_epic_not_found());
  if (found.length !== wanted.length) {
    return fail(m.projects_err_labels_gone());
  }

  const before = new Set(current.map((l) => l.labelId));
  const added = found.filter((l) => !before.has(l.id));
  const removed = current.filter((l) => !wanted.includes(l.labelId));
  if (added.length === 0 && removed.length === 0) return { ok: true };

  const writes: BatchItem<'pg'>[] = [db.delete(epicLabelLinks).where(eq(epicLabelLinks.epicId, epic.id))];
  if (wanted.length) {
    writes.push(db.insert(epicLabelLinks).values(wanted.map((labelId) => ({ epicId: epic.id, labelId }))));
  }

  const names = (list: { name: string }[]) => list.map((l) => l.name).join(', ');
  const summary =
    added.length && !removed.length
      ? `added ${added.length > 1 ? 'labels' : 'label'} ${names(added)} to epic ${epic.name}`
      : removed.length && !added.length
        ? `removed ${removed.length > 1 ? 'labels' : 'label'} ${names(removed)} from epic ${epic.name}`
        : `changed the labels of epic ${epic.name}`;
  await commitWithEvents(writes, [
    {
      projectId,
      ticketId: null,
      actorId: userId,
      type: 'epic.labels_changed',
      data: {
        summary,
        epicId: epic.id,
        epicName: epic.name,
        added: added.map((l) => ({ id: l.id, name: l.name })),
        removed: removed.map((l) => ({ id: l.labelId, name: l.name })),
      },
    },
  ]);
  refreshesData();
  return { ok: true };
});
