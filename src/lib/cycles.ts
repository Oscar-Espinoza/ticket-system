// Cycle reads, scheduling and history (server only). NO AUTHORIZATION here —
// callers (actions, pages under the membership-checked project layout, the
// automation runner) authorize first. Every query is scoped by projectId.
//
// Stats are rebuilt from history instead of the live `cycle_id` column alone:
// rolled-over issues leave a cycle when it completes, but they still belong to
// its scope, burndown and velocity. Membership intervals come from the
// `issue.updated` activity rows whose changes include a `cycleId` change.

import { m } from '@/lib/i18n';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';

import { db } from '@/lib/db';
import { activities, cycles, projects, tickets, workflowStates } from '@/db/schema';
import { hasPgCode } from '@/lib/db-errors';
import { publishIssueEvents, type StoredIssueEvent } from '@/lib/events';
import { planBulkUpdate, BULK_MAX, type IssueActor } from '@/lib/issue-service';
import {
  EMPTY_TOTALS,
  MAX_COOLDOWN_WEEKS,
  MAX_CYCLE_WEEKS,
  MIN_CYCLE_WEEKS,
  UPCOMING_CYCLES,
  alignOnOrAfter,
  alignOnOrBefore,
  utcDay,
  type BurndownPoint,
  type CycleCadence,
  type CycleTotals,
} from '@/lib/cycle-utils';
import { ticketVersion } from '@/lib/tickets';
import { DAY_MS, WEEK_MS } from '@/lib/time';
import { openStateType } from '@/lib/workflow-server';

export type CycleRow = typeof cycles.$inferSelect;

/** Cap on the cycle-change history read per project (newest kept). */
const HISTORY_LIMIT = 5000;

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** All cycles of a project, oldest first. */
export function getProjectCycles(projectId: string): Promise<CycleRow[]> {
  return db
    .select()
    .from(cycles)
    .where(eq(cycles.projectId, projectId))
    .orderBy(asc(cycles.startsAt), asc(cycles.number));
}

export async function getCycle(projectId: string, cycleId: string): Promise<CycleRow | null> {
  if (!projectId || !cycleId) return null;
  const [row] = await db
    .select()
    .from(cycles)
    .where(and(eq(cycles.projectId, projectId), eq(cycles.id, cycleId)))
    .limit(1);
  return row ?? null;
}

export function isCurrentCycle(row: CycleRow, now: Date): boolean {
  return !row.completedAt && row.startsAt <= now && now < row.endsAt;
}

/** Any cycle other than `exceptId` overlapping [startsAt, endsAt)? */
export async function findOverlappingCycle(
  projectId: string,
  startsAt: Date,
  endsAt: Date,
  exceptId?: string,
): Promise<CycleRow | null> {
  const [row] = await db
    .select()
    .from(cycles)
    .where(
      and(
        eq(cycles.projectId, projectId),
        lt(cycles.startsAt, endsAt),
        gt(cycles.endsAt, startsAt),
        exceptId ? ne(cycles.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return row ?? null;
}

// All writers of cycle dates lock the project before modifying the schedule.
// A separate statement then checks the final ranges (rescheduling can have
// transient overlaps). As in issue-service, 22012 rolls back the whole batch.
export function lockCycleSchedule(projectId: string) {
  return db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for('no key update');
}

export function assertCycleDates(projectId: string, changedIds: string[]) {
  const ids = sql.join(changedIds.map((id) => sql`${id}`), sql`, `);
  return db.execute(sql`
    select 1 / case when exists (
      select 1 from ${cycles} a join ${cycles} b
        on a.project_id = b.project_id and a.id <> b.id
        and a.starts_at < b.ends_at and b.starts_at < a.ends_at
      where a.project_id = ${projectId} and a.id in (${ids})
    ) then 0 else 1 end
  `);
}

/** Insert cycles with the next free numbers. Unique (project, number) is the race backstop. */
export async function insertCycles(
  projectId: string,
  slots: { startsAt: Date; endsAt: Date; name?: string | null; description?: string | null }[],
): Promise<CycleRow[]> {
  if (slots.length === 0) return [];
  const [{ top }] = await db
    .select({ top: max(cycles.number) })
    .from(cycles)
    .where(eq(cycles.projectId, projectId));
  const now = new Date();
  const values = slots.map((slot, i) => ({
    id: crypto.randomUUID(),
    projectId,
    number: (top ?? 0) + i + 1,
    name: slot.name ?? null,
    description: slot.description ?? null,
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    completedAt: null,
    createdAt: now,
  }));
  const [, created] = await db.batch([
    lockCycleSchedule(projectId),
    db.insert(cycles).values(values).returning(),
    assertCycleDates(projectId, values.map((row) => row.id)),
  ]);
  return created;
}

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

/**
 * Keep a current cycle and UPCOMING_CYCLES upcoming ones scheduled. While a
 * cycle is open the cadence continues from the latest cycle's end (weekday
 * changes re-lay those through rescheduleUpcomingCycles); otherwise a fresh
 * cadence starts on the most recent `weekday` (project.cycle_start_weekday).
 * Gaps (nobody opened the project for weeks) are skipped whole-cycle, so no
 * empty past cycles are created. Consecutive cycles are `cooldownWeeks` apart.
 */
export async function ensureUpcomingCycles(
  projectId: string,
  { durationWeeks, weekday, cooldownWeeks }: CycleCadence,
  now: Date,
): Promise<CycleRow[]> {
  const rows = await getProjectCycles(projectId);
  const duration = clampWeeks(durationWeeks) * WEEK_MS;
  const cooldown = clampCooldown(cooldownWeeks) * WEEK_MS;
  const period = duration + cooldown;
  const t = now.getTime();

  const lastEnd = rows.length ? Math.max(...rows.map((row) => row.endsAt.getTime())) : null;
  const hasOpen = rows.some((row) => !row.completedAt && row.endsAt.getTime() > t);
  let cursor: number;
  if (lastEnd !== null && hasOpen) {
    cursor = lastEnd + cooldown;
  } else {
    // Fresh cadence: no cycles yet, or every cycle is over.
    cursor = alignOnOrBefore(now, weekday).getTime();
    if (lastEnd !== null && cursor < lastEnd + cooldown) {
      cursor = alignOnOrAfter(lastEnd + cooldown, weekday).getTime();
    }
  }
  if (cursor + duration <= t) {
    cursor += Math.floor((t - cursor) / period) * period;
    // Landed inside a cooldown: the next cycle starts after it.
    if (cursor + duration <= t) cursor += period;
  }

  const slots: { startsAt: Date; endsAt: Date }[] = [];
  const push = () => {
    slots.push({ startsAt: new Date(cursor), endsAt: new Date(cursor + duration) });
    cursor += period;
  };
  if (cursor <= t && !rows.some((row) => isCurrentCycle(row, now))) push();
  let upcoming = rows.filter((row) => !row.completedAt && row.startsAt.getTime() > t).length;
  while (upcoming < UPCOMING_CYCLES) {
    push();
    upcoming++;
  }
  return insertCycles(projectId, slots);
}

/**
 * Re-lay the cycles that haven't started yet after a duration / weekday /
 * cooldown change: from the current cycle's end (moved forward to the chosen
 * weekday when needed — at most 6 extra days) plus the cooldown, else from the
 * next `weekday` that also respects the last cycle's cooldown.
 */
export async function rescheduleUpcomingCycles(
  projectId: string,
  { durationWeeks, weekday, cooldownWeeks }: CycleCadence,
  now: Date = new Date(),
): Promise<void> {
  const rows = await getProjectCycles(projectId);
  const duration = clampWeeks(durationWeeks) * WEEK_MS;
  const cooldown = clampCooldown(cooldownWeeks) * WEEK_MS;
  const current = rows.find((row) => isCurrentCycle(row, now));
  const upcoming = rows.filter((row) => !row.completedAt && row.startsAt > now);

  const statements: BatchItem<'pg'>[] = [];
  let anchor: number;
  if (current) {
    const end = alignOnOrAfter(current.endsAt, weekday).getTime();
    if (end !== current.endsAt.getTime()) {
      statements.push(
        db
          .update(cycles)
          .set({ endsAt: new Date(end) })
          .where(and(eq(cycles.id, current.id), eq(cycles.projectId, projectId), isNull(cycles.completedAt))),
      );
    }
    anchor = end + cooldown;
  } else {
    anchor = alignOnOrAfter(utcDay(now).getTime() + DAY_MS, weekday).getTime();
    const started = rows.filter((row) => row.startsAt <= now);
    if (started.length) {
      const lastEnd = Math.max(...started.map((row) => row.endsAt.getTime()));
      if (lastEnd + cooldown > anchor) anchor = alignOnOrAfter(lastEnd + cooldown, weekday).getTime();
    }
  }

  upcoming.forEach((row, i) => {
    const startsAt = new Date(anchor + i * (duration + cooldown));
    const endsAt = new Date(startsAt.getTime() + duration);
    if (startsAt.getTime() === row.startsAt.getTime() && endsAt.getTime() === row.endsAt.getTime()) {
      return;
    }
    statements.push(
      db
        .update(cycles)
        .set({ startsAt, endsAt })
        .where(and(eq(cycles.id, row.id), eq(cycles.projectId, projectId), isNull(cycles.completedAt))),
    );
  });
  if (statements.length) {
    const changed = current ? [current, ...upcoming] : upcoming;
    await db.batch([
      lockCycleSchedule(projectId),
      ...statements,
      assertCycleDates(projectId, changed.map((row) => row.id)),
    ]);
  }
}

function clampCooldown(weeks: number): number {
  return Math.min(MAX_COOLDOWN_WEEKS, Math.max(0, Math.round(weeks) || 0));
}

function clampWeeks(weeks: number): number {
  return Math.min(MAX_CYCLE_WEEKS, Math.max(MIN_CYCLE_WEEKS, Math.round(weeks) || 2));
}

// ---------------------------------------------------------------------------
// Completion + rollover
// ---------------------------------------------------------------------------

/** The cycle unfinished issues roll into: the earliest open cycle after `cycle`. */
export async function findNextCycle(projectId: string, cycle: CycleRow): Promise<CycleRow | null> {
  const [row] = await db
    .select()
    .from(cycles)
    .where(
      and(
        eq(cycles.projectId, projectId),
        isNull(cycles.completedAt),
        ne(cycles.id, cycle.id),
        gte(cycles.startsAt, cycle.startsAt),
      ),
    )
    .orderBy(asc(cycles.startsAt))
    .limit(1);
  return row ?? null;
}

export type CompleteCycleResult =
  | { ok: true; moved: number; next: CycleRow | null }
  | { ok: false; error: string };

/**
 * Mark a cycle completed; with `rollover`, move its unfinished (not completed /
 * canceled, not archived / deleted) issues into the next open cycle through the
 * issue service, so each move lands in activity like any other edit.
 */
export async function completeCycle(
  actor: IssueActor,
  projectId: string,
  cycleId: string,
  { completedAt, rollover, automatic }: { completedAt: Date; rollover: boolean; automatic?: boolean },
): Promise<CompleteCycleResult> {
  // If an issue moved or the schedule changed during planning, refresh the
  // entire snapshot once. A failed rollover must leave the cycle retryable.
  retry: for (let attempt = 0; attempt < 2; attempt++) {
    const cycle = await getCycle(projectId, cycleId);
    if (!cycle || cycle.completedAt || cycle.startsAt > completedAt ||
        (automatic && +cycle.endsAt !== +completedAt)) {
      return { ok: false, error: m.projects_err_cycle_not_found_or_completed() };
    }
    const next = rollover ? await findNextCycle(projectId, cycle) : null;
    const statements: BatchItem<'pg'>[] = [];
    const stored: StoredIssueEvent[] = [];
    if (next) {
      const eligible = db
        .select({ id: tickets.id, version: ticketVersion })
        .from(tickets)
        .innerJoin(workflowStates, eq(tickets.stateId, workflowStates.id))
        .where(and(
          eq(tickets.projectId, projectId), eq(tickets.cycleId, cycle.id),
          isNull(tickets.archivedAt), isNull(tickets.deletedAt), openStateType(),
        ));
      const unfinished = await eligible.orderBy(asc(tickets.id));
      for (let i = 0; i < unfinished.length; i += BULK_MAX) {
        const batch = unfinished.slice(i, i + BULK_MAX);
        const plan = await planBulkUpdate(actor, projectId, batch.map((row) => row.id), { cycleId: next.id }, {
          expectedVersions: new Map(batch.map((row) => [row.id, row.version])),
        });
        if (!plan.ok) {
          if (attempt === 0) continue retry;
          return plan;
        }
        statements.push(...plan.statements);
        stored.push(...plan.stored);
      }
      // The version guards only cover the original candidates. A new issue,
      // move-in or reopen committed during planning must also roll over.
      // Run after all moves, even when the initial scan found nothing.
      statements.push(db.execute(sql`
        select 1 / case when exists (${eligible}) then 0 else 1 end
      `));
    }

    // Check the successor after taking the schedule lock. Abort the batch if
    // another completion, reschedule or insertion invalidated this plan.
    const sameNext = rollover ? sql`and (
      select id from ${cycles} where project_id = ${projectId} and id <> ${cycle.id}
        and completed_at is null and starts_at >= ${cycle.startsAt.toISOString()}::timestamp
      order by starts_at limit 1
    ) is not distinct from ${next?.id ?? null}::text` : sql``;
    const complete = db.execute(sql`
      with changed as (
        update ${cycles} set completed_at = ${completedAt.toISOString()}::timestamp
        where project_id = ${projectId} and id = ${cycleId} and completed_at is null
          and starts_at = ${cycle.startsAt.toISOString()}::timestamp
          and ends_at = ${cycle.endsAt.toISOString()}::timestamp
          ${sameNext}
        returning id
      )
      select 1 / case when count(*) = 1 then 1 else 0 end from changed
    `);
    try {
      await db.batch([lockCycleSchedule(projectId), complete, ...statements]);
    } catch (err) {
      if (hasPgCode(err, '22012') || hasPgCode(err, '40P01')) continue;
      throw err;
    }
    if (stored.length) publishIssueEvents(stored);
    return { ok: true, moved: stored.length, next };
  }
  return { ok: false, error: m.projects_schedule_conflict() };
}

/**
 * Automation: complete every cycle whose end has passed (completedAt = its
 * end). `rollover` = project.cycle_auto_rollover: move unfinished issues into
 * the next cycle, or leave them in the completed one.
 */
export async function completeEndedCycles(
  actor: IssueActor,
  projectId: string,
  now: Date,
  { rollover }: { rollover: boolean },
): Promise<void> {
  const ended = await db
    .select({ id: cycles.id, endsAt: cycles.endsAt })
    .from(cycles)
    .where(
      and(
        eq(cycles.projectId, projectId),
        isNull(cycles.completedAt),
        lte(cycles.endsAt, now),
      ),
    )
    .orderBy(asc(cycles.startsAt));
  for (const cycle of ended) {
    const result = await completeCycle(actor, projectId, cycle.id, {
      completedAt: cycle.endsAt,
      automatic: true,
      rollover,
    });
    if (!result.ok) console.error('[cycles] complete failed', cycle.id, result.error);
  }
}

// ---------------------------------------------------------------------------
// History → totals, burndown, velocity
// ---------------------------------------------------------------------------

interface HistoryIssue {
  id: string;
  cycleId: string | null;
  estimate: number | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  canceledAt: Date | null;
}

interface CycleMove {
  ticketId: string;
  at: Date;
  from: string | null;
  to: string | null;
}

export interface CycleHistory {
  issues: HistoryIssue[];
  /** Per ticket, oldest first. */
  moves: Map<string, CycleMove[]>;
}

function refId(value: unknown): string | null {
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id: unknown }).id;
    return typeof id === 'string' ? id : null;
  }
  return null;
}

/**
 * Every non-deleted issue that is, or ever was, in a cycle of the project, plus
 * their cycle moves. ONE round trip.
 */
export async function loadCycleHistory(projectId: string): Promise<CycleHistory> {
  const cycleChange = and(
    eq(activities.projectId, projectId),
    eq(activities.type, 'issue.updated'),
    isNotNull(activities.ticketId),
    sql`${activities.data} @> ${JSON.stringify({ changes: [{ field: 'cycleId' }] })}::jsonb`,
  );
  const [moveRows, issueRows] = await db.batch([
    db
      .select({ ticketId: activities.ticketId, data: activities.data, at: activities.createdAt })
      .from(activities)
      .where(cycleChange)
      .orderBy(desc(activities.createdAt))
      .limit(HISTORY_LIMIT),
    db
      .select({
        id: tickets.id,
        cycleId: tickets.cycleId,
        estimate: tickets.estimate,
        createdAt: tickets.createdAt,
        startedAt: tickets.startedAt,
        completedAt: tickets.completedAt,
        canceledAt: tickets.canceledAt,
      })
      .from(tickets)
      .where(
        and(
          eq(tickets.projectId, projectId),
          isNull(tickets.deletedAt),
          or(
            isNotNull(tickets.cycleId),
            inArray(
              tickets.id,
              db
                .select({ id: sql<string>`${activities.ticketId}` })
                .from(activities)
                .where(cycleChange),
            ),
          ),
        ),
      ),
  ]);

  const moves = new Map<string, CycleMove[]>();
  for (const row of moveRows.reverse()) {
    if (!row.ticketId) continue;
    const changes = Array.isArray(row.data.changes) ? row.data.changes : [];
    const change = changes.find(
      (c): c is { field: string; from: unknown; to: unknown } =>
        !!c && typeof c === 'object' && (c as { field?: unknown }).field === 'cycleId',
    );
    if (!change) continue;
    const move = { ticketId: row.ticketId, at: row.at, from: refId(change.from), to: refId(change.to) };
    const list = moves.get(row.ticketId);
    if (list) list.push(move);
    else moves.set(row.ticketId, [move]);
  }
  return { issues: issueRows, moves };
}

type Interval = [start: number, end: number];

/** When each issue was in `cycleId` (ms intervals; open end = Infinity). */
function membership(history: CycleHistory, cycleId: string): Map<HistoryIssue, Interval[]> {
  const result = new Map<HistoryIssue, Interval[]>();
  for (const issue of history.issues) {
    const moves = (history.moves.get(issue.id) ?? []).filter(
      (m) => m.from === cycleId || m.to === cycleId,
    );
    const intervals: Interval[] = [];
    if (moves.length === 0) {
      if (issue.cycleId === cycleId) intervals.push([issue.createdAt.getTime(), Infinity]);
    } else {
      // No "moved in" before the first "moved out" → it was created in the cycle.
      let since: number | null = moves[0].from === cycleId ? issue.createdAt.getTime() : null;
      for (const move of moves) {
        const at = move.at.getTime();
        if (move.to === cycleId && since === null) since = at;
        else if (move.from === cycleId && since !== null) {
          intervals.push([since, at]);
          since = null;
        }
      }
      if (since !== null) intervals.push([since, Infinity]);
    }
    if (intervals.length) result.set(issue, intervals);
  }
  return result;
}

function totalsAt(members: Map<HistoryIssue, Interval[]>, t: number): CycleTotals {
  const totals = { ...EMPTY_TOTALS };
  for (const [issue, intervals] of members) {
    if (!intervals.some(([start, end]) => start <= t && t < end)) continue;
    // Canceled issues leave the scope; completed ones stay in it (as done).
    if (issue.canceledAt && issue.canceledAt.getTime() <= t) continue;
    const points = issue.estimate ?? 0;
    totals.scope++;
    totals.scopePoints += points;
    if (issue.completedAt && issue.completedAt.getTime() <= t) {
      totals.completed++;
      totals.completedPoints += points;
    } else if (issue.startedAt && issue.startedAt.getTime() <= t) {
      totals.started++;
      totals.startedPoints += points;
    }
  }
  return totals;
}

/** The moment a cycle's numbers are read at: now, or when it ended / was completed. */
export function cycleReadTime(cycle: CycleRow, now: Date = new Date()): number {
  let t = Math.min(now.getTime(), cycle.endsAt.getTime() - 1);
  if (cycle.completedAt) t = Math.min(t, cycle.completedAt.getTime());
  return t;
}

/** Totals at the read time (upcoming cycles: what's planned into them so far). */
export function cycleTotals(
  history: CycleHistory,
  cycle: CycleRow,
  now: Date = new Date(),
): CycleTotals {
  return totalsAt(membership(history, cycle.id), cycleReadTime(cycle, now));
}

/** Start-of-cycle sample, then one per elapsed day (the current day read at `now`). */
export function cycleBurndown(
  history: CycleHistory,
  cycle: CycleRow,
  now: Date = new Date(),
): BurndownPoint[] {
  const members = membership(history, cycle.id);
  const start = cycle.startsAt.getTime();
  const limit = cycleReadTime(cycle, now);
  const days = Math.max(1, Math.round((cycle.endsAt.getTime() - start) / DAY_MS));
  const points: BurndownPoint[] = [];
  if (start > now.getTime()) return points;
  points.push({ at: cycle.startsAt, day: null, totals: totalsAt(members, start) });
  for (let i = 1; i <= days; i++) {
    const dayStart = start + (i - 1) * DAY_MS;
    if (dayStart > limit) break;
    const at = Math.min(start + i * DAY_MS - 1, limit);
    points.push({ at: new Date(at), day: new Date(dayStart), totals: totalsAt(members, at) });
  }
  return points;
}
