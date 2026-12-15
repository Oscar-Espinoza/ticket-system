// Daily cron job: tell the assignee when an issue's follow-up date arrives.
//
// An open, active issue whose `follow_up` is today or earlier (so dates that
// arrived while the cron was down are caught up), whose assignee is currently a
// member of its project, and that was not yet notified for that date is claimed
// with a conditional update that sets `follow_up_notified_on = follow_up`. A
// rerun the same day, or a retry after a crash, finds nothing left to claim, so
// nobody is notified twice. Claims and inbox rows commit in the same transaction,
// so a failed insert leaves the issue eligible for the next run.
//
// Re-arm rule (as built): a follow-up notifies once per date VALUE, tracked by
// `follow_up_notified_on` (the last date notified). Changing `follow_up` to a new
// date re-arms it. Changing it and then back to the date already notified, or
// reassigning the issue after the notification, does not notify again.
//
// Who: only the assignee, and only while they are still a project member.
// Issues without an assignee, or whose assignee has left the project (removing
// a member does not unassign their issues), are skipped and stay unclaimed, so
// assigning one later notifies the new assignee on the next run. Completed /
// canceled, archived and trashed issues are skipped (unclaimed: reopening
// re-arms them). The follow-up date is left as it is.
//
// "Today" is the server's calendar date (toDateString(now)), the same
// convention as the due-date filters (`due:overdue`) — UTC on Vercel and in
// the Docker image.

import { and, asc, eq, exists, isNotNull, isNull, lte, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { claimTickets } from '@/lib/cron/claim-tickets';
import { hasPgCode } from '@/lib/db-errors';
import { projectMembers, projects, tickets, users, workflowStates, type notifications } from '@/db/schema';
import { toDateString } from '@/lib/dates';
import { createNotifications } from '@/lib/notifications/create';
import { formatIssueKey, ticketVersion } from '@/lib/tickets';
import { openStateType } from '@/lib/workflow-server';

const BATCH = 500;
/** Safety valve: at most this many batches per run (the next run continues). */
const MAX_BATCHES = 10;

type NotificationInsert = typeof notifications.$inferInsert;

/**
 * What may be notified now: arrived, not yet notified for this date, live, in an
 * open state, and assigned to someone who is currently a member of the issue's
 * project. The one predicate for both the SELECT and the claim, so they cannot
 * disagree (an issue closed in between is not claimed). An issue that fails any
 * part stays unclaimed and notifies once it qualifies (e.g. reassigned to a member).
 * The first conditions match ticket_follow_up_pending_idx.
 */
function pending(today: string) {
  return and(
    isNotNull(tickets.followUp),
    lte(tickets.followUp, today),
    sql`${tickets.followUpNotifiedOn} is distinct from ${tickets.followUp}`,
    isNull(tickets.archivedAt),
    isNull(tickets.deletedAt),
    isNotNull(tickets.assigneeId),
    exists(
      db
        .select({ one: sql`1` })
        .from(workflowStates)
        .where(and(sql`${workflowStates.id} = ${tickets.stateId}`, openStateType())),
    ),
    exists(
      db
        .select({ one: sql`1` })
        .from(projectMembers)
        .where(
          and(
            sql`${projectMembers.projectId} = ${tickets.projectId}`,
            sql`${projectMembers.userId} = ${tickets.assigneeId}`,
          ),
        ),
    ),
  )!;
}

/** Notification summary; the inbox shows it capitalized ("Follow-up date reached — waiting on Ana"). */
export function followUpSummary(waitingOnName: string | null): string {
  return waitingOnName ? `follow-up date reached — waiting on ${waitingOnName}` : 'follow-up date reached';
}

async function notifyBatch(now: Date, today: string, projectId?: string): Promise<number | null> {
  const due = await db
    .select({
      id: tickets.id,
      projectId: tickets.projectId,
      key: projects.ticketKey,
      number: tickets.ticketNumber,
      title: tickets.title,
      assigneeId: tickets.assigneeId,
      version: ticketVersion,
      waitingOnName: users.name,
    })
    .from(tickets)
    .innerJoin(projects, eq(projects.id, tickets.projectId))
    .leftJoin(users, eq(users.id, tickets.waitingOnId))
    .where(and(pending(today), projectId ? eq(tickets.projectId, projectId) : undefined))
    .orderBy(asc(tickets.followUp), asc(tickets.id))
    .limit(BATCH);
  if (!due.length) return 0;

  const rows: NotificationInsert[] = due.map((issue) => ({
    id: crypto.randomUUID(),
    userId: issue.assigneeId!,
    projectId: issue.projectId,
    ticketId: issue.id,
    actorId: null,
    type: 'follow_up',
    data: {
      key: formatIssueKey(issue.key, issue.number),
      title: issue.title,
      summary: followUpSummary(issue.waitingOnName),
    },
    createdAt: now,
  }));

  const claim = claimTickets(due, sql`follow_up_notified_on = ${tickets.followUp}`, pending(today));
  try {
    await createNotifications(rows, { beforeInsert: [claim] });
  } catch (err) {
    if (hasPgCode(err, '22012')) return null;
    throw err;
  }
  return due.length;
}

export async function run(now: Date, projectId?: string): Promise<string> {
  const today = toDateString(now);
  let notified = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const count = await notifyBatch(now, today, projectId);
    if (count === null) continue;
    notified += count;
    if (count < BATCH) break;
  }
  return `${notified} follow-ups due`;
}
