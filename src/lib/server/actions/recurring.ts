// Recurring issue schedules. Writers (members and up) manage them — the same
// bar as creating issues; every row is addressed by (projectId, id).

import { m } from '@/lib/i18n';
import { and, count, eq } from 'drizzle-orm';

import { db } from '@/lib/db';
import { recurringIssues } from '@/db/schema';
import { projectAction } from '@/lib/action-auth';
import { DESCRIPTION_MAX, TITLE_MAX } from '@/lib/issue-service';
import {
  createFromSchedule,
  firstRunFrom,
  toRecurringIssue,
  type RecurringRow,
} from '@/lib/recurring';
import { sanitizeIssueDefaults, TEMPLATE_FIELDS } from '@/lib/issue-defaults';
import { utcDay } from '@/lib/cycle-utils';
import {
  fail,
  optionalText,
  refreshesData,
  refuse,
  requiredText,
  type ActionResult,
} from '@/lib/server/action-kit';
import {
  DUE_IN_DAYS_MAX,
  normalizeSchedule,
  sameSchedule,
  type RecurringDefaults,
  type RecurringIssue,
  type RecurringSchedule,
} from '@/lib/recurring-schedule';

type Field = 'title' | 'description' | 'schedule' | 'dueInDays';
export type RecurringResult = ActionResult<{ recurring: RecurringIssue }, Field>;

const MAX_PER_PROJECT = 50;

interface RecurringInput {
  projectId: string;
  title: string;
  description?: string;
  data: RecurringDefaults;
  schedule: RecurringSchedule;
}

/** Shape + ownership checks shared by create and update. */
async function validate(input: RecurringInput) {
  const title = requiredText(input.title, 'title', TITLE_MAX);
  const description = optionalText(input.description, 'description', DESCRIPTION_MAX);
  const parsed = normalizeSchedule(input.schedule);
  if (!parsed.ok) refuse(parsed.error, 'schedule');

  const raw = input.data && typeof input.data === 'object' ? input.data : {};
  const dueInDays = raw.dueInDays ?? null;
  if (
    dueInDays !== null &&
    (!Number.isInteger(dueInDays) || dueInDays < 0 || dueInDays > DUE_IN_DAYS_MAX)
  ) {
    refuse(m.projects_err_due_range({ max: DUE_IN_DAYS_MAX }), 'dueInDays');
  }
  // Only ids of this project survive.
  const props = await sanitizeIssueDefaults(input.projectId, raw, TEMPLATE_FIELDS);
  const data: RecurringDefaults = { ...props, ...(dueInDays !== null ? { dueInDays } : {}) };
  return { title, description, data, schedule: parsed.schedule };
}

const notFound = () => refuse(m.projects_err_recurring_not_found());

async function findRow(projectId: string, id: unknown): Promise<RecurringRow> {
  if (typeof id !== 'string' || !id) return notFound();
  const [row] = await db
    .select()
    .from(recurringIssues)
    .where(and(eq(recurringIssues.projectId, projectId), eq(recurringIssues.id, id)))
    .limit(1);
  return row ?? notFound();
}

const noRuns = () => refuse(m.projects_err_no_runs(), 'schedule');

export const createRecurringIssue = projectAction('write', async (
  input: RecurringInput,
  { userId },
): Promise<RecurringResult> => {
  const valid = await validate(input);

  const [{ total }] = await db
    .select({ total: count() })
    .from(recurringIssues)
    .where(eq(recurringIssues.projectId, input.projectId));
  if (total >= MAX_PER_PROJECT) {
    return fail(m.projects_err_recurring_max({ max: MAX_PER_PROJECT }));
  }

  const now = new Date();
  const nextRunAt = firstRunFrom(valid.schedule, now, null);
  if (!nextRunAt) return noRuns();
  const [row] = await db
    .insert(recurringIssues)
    .values({
      id: crypto.randomUUID(),
      projectId: input.projectId,
      createdById: userId,
      title: valid.title,
      description: valid.description,
      data: valid.data as Record<string, unknown>,
      schedule: valid.schedule as unknown as Record<string, unknown>,
      nextRunAt,
      lastRunAt: null,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  refreshesData();
  return { ok: true, recurring: toRecurringIssue(row) };
});

export const updateRecurringIssue = projectAction('write', async (
  input: RecurringInput & { id: string },
): Promise<RecurringResult> => {
  const existing = await findRow(input.projectId, input.id);
  const valid = await validate(input);

  // Only a cadence change moves the next run (never back onto today's issue).
  const before = normalizeSchedule(existing.schedule);
  const cadenceChanged = !before.ok || !sameSchedule(before.schedule, valid.schedule);
  let nextRunAt = existing.nextRunAt;
  if (cadenceChanged) {
    const next = firstRunFrom(valid.schedule, new Date(), existing.lastRunAt);
    if (!next) return noRuns();
    nextRunAt = next;
  }
  const [row] = await db
    .update(recurringIssues)
    .set({
      title: valid.title,
      description: valid.description,
      data: valid.data as Record<string, unknown>,
      schedule: valid.schedule as unknown as Record<string, unknown>,
      nextRunAt,
      updatedAt: new Date(),
    })
    .where(and(eq(recurringIssues.projectId, input.projectId), eq(recurringIssues.id, existing.id)))
    .returning();
  if (!row) return notFound();
  refreshesData();
  return { ok: true, recurring: toRecurringIssue(row) };
});

export const setRecurringIssueEnabled = projectAction('write', async (input: {
  projectId: string;
  id: string;
  enabled: boolean;
}): Promise<RecurringResult> => {
  const existing = await findRow(input.projectId, input.id);
  const enabled = input.enabled === true;

  let nextRunAt = existing.nextRunAt;
  if (enabled && !existing.enabled) {
    // Resuming doesn't back-fill the paused period.
    const parsed = normalizeSchedule(existing.schedule);
    const next = parsed.ok ? firstRunFrom(parsed.schedule, new Date(), existing.lastRunAt) : null;
    if (!next) return noRuns();
    nextRunAt = next;
  }
  const [row] = await db
    .update(recurringIssues)
    .set({ enabled, nextRunAt, updatedAt: new Date() })
    .where(and(eq(recurringIssues.projectId, input.projectId), eq(recurringIssues.id, existing.id)))
    .returning();
  if (!row) return notFound();
  refreshesData();
  return { ok: true, recurring: toRecurringIssue(row) };
});

export const deleteRecurringIssue = projectAction('write', async (input: {
  projectId: string;
  id: string;
}): Promise<ActionResult> => {
  if (typeof input.id !== 'string' || !input.id) return notFound();
  const [row] = await db
    .delete(recurringIssues)
    .where(and(eq(recurringIssues.projectId, input.projectId), eq(recurringIssues.id, input.id)))
    .returning({ id: recurringIssues.id });
  if (!row) return notFound();
  refreshesData();
  return { ok: true };
});

/** Create one issue now; the schedule itself is untouched. */
export const runRecurringIssueNow = projectAction('write', async (input: {
  projectId: string;
  id: string;
}, { userId }): Promise<ActionResult<{ key: string }>> => {
  const existing = await findRow(input.projectId, input.id);

  // Created as the person clicking, like any manual create.
  const result = await createFromSchedule(
    { ...existing, createdById: userId },
    utcDay(new Date()),
  );
  if (!result.ok) return fail(result.error);
  refreshesData();
  return { ok: true, key: result.issue.key };
});
