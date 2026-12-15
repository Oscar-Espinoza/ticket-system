// Daily cron job: flag SLA breaches and notify. An open, active issue
// whose `sla_due_at` has passed gets `sla_breached_at` — claimed with a
// conditional update, so a retried run never flags or notifies twice. The
// assignee and subscribers (still project members, type not switched off) get
// an inbox row, then the external channels. Completed / canceled issues never
// breach: their clock stopped.

import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { projectMembers, projects, tickets, workflowStates, type notifications } from '@/db/schema';
import { ISSUE_EVENT } from '@/lib/event-names';
import { prepareIssueEvents, publishIssueEvents } from '@/lib/events';
import { hasPgCode } from '@/lib/db-errors';
import { claimTickets } from '@/lib/cron/claim-tickets';
import { formatIssueKey, ticketVersion } from '@/lib/tickets';
import { createNotifications } from '@/lib/notifications/create';
import { slaPastDue } from '@/lib/sla-server';
import { getSubscriberIdsByTicket } from '@/lib/subscriptions';
import { openStateType } from '@/lib/workflow-server';

const BATCH = 500;
/** Safety valve: at most this many batches per run (the next run continues). */
const MAX_BATCHES = 10;
const SUMMARY = 'SLA breached';
/** The activity line's summary (the notification's is SUMMARY). */
const EVENT_SUMMARY = 'breached its SLA';

type NotificationInsert = typeof notifications.$inferInsert;

async function flagBatch(now: Date, projectId?: string): Promise<number | null> {
  const due = await db
    .select({
      id: tickets.id, version: ticketVersion, projectId: tickets.projectId, title: tickets.title,
      assigneeId: tickets.assigneeId, prefix: projects.ticketKey, number: tickets.ticketNumber,
    })
    .from(tickets)
    .innerJoin(projects, eq(projects.id, tickets.projectId))
    .innerJoin(workflowStates, eq(tickets.stateId, workflowStates.id))
    .where(
      and(
        projectId ? eq(tickets.projectId, projectId) : undefined,
        slaPastDue(now),
        isNull(tickets.slaBreachedAt),
        isNull(tickets.archivedAt),
        isNull(tickets.deletedAt),
        openStateType(),
      ),
    )
    .orderBy(asc(tickets.id))
    .limit(BATCH);
  if (due.length === 0) return 0;

  const projectIds = [...new Set(due.map((row) => row.projectId))];
  const [memberRows, subscribers] = await Promise.all([
    db
      .select({ projectId: projectMembers.projectId, userId: projectMembers.userId })
      .from(projectMembers)
      .where(inArray(projectMembers.projectId, projectIds)),
    getSubscriberIdsByTicket(due.map((row) => row.id)),
  ]);
  const members = new Set(memberRows.map((row) => `${row.projectId}:${row.userId}`));

  const rows: NotificationInsert[] = [];
  const events = due.map((issue) => {
    const data = { key: formatIssueKey(issue.prefix, issue.number), title: issue.title, summary: SUMMARY };
    const recipients = new Set([issue.assigneeId, ...(subscribers.get(issue.id) ?? [])]);
    for (const userId of recipients) {
      if (!userId) continue;
      // Removed members are never notified; their type switch is applied on creation.
      if (!members.has(`${issue.projectId}:${userId}`)) continue;
      rows.push({
        id: crypto.randomUUID(),
        userId,
        projectId: issue.projectId,
        ticketId: issue.id,
        actorId: null,
        type: 'sla_breached',
        data,
        createdAt: now,
      });
    }
    return {
      projectId: issue.projectId,
      ticketId: issue.id,
      actorId: null,
      type: ISSUE_EVENT.slaBreached,
      data: { ...data, summary: EVENT_SUMMARY },
      createdAt: now,
    };
  });

  // Claim, activity and inbox are indivisible. The version check also
  // rejects a ticket closed, moved or reprioritized since the scan.
  const claim = claimTickets(due, sql`sla_breached_at = ${now.toISOString()}::timestamp`);
  const { stored, insert } = prepareIssueEvents(events);
  try {
    await createNotifications(rows, { beforeInsert: [claim, insert] });
  } catch (err) {
    if (hasPgCode(err, '22012')) return null;
    throw err;
  }
  publishIssueEvents(stored);
  return due.length;
}

export async function run(now: Date, projectId?: string): Promise<string> {
  let flagged = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const count = await flagBatch(now, projectId);
    if (count === null) continue;
    flagged += count;
    if (count < BATCH) break;
  }
  return `flagged ${flagged} breached issues`;
}
