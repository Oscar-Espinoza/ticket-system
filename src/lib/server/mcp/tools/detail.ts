// The issue-detail payload shared by get_issue and the write tools: the issue,
// its newest comments, sub-issues, relations, cycle and epic. Everything is
// read within the issue's own project (listIssueRelations only returns
// relations inside it), which ./access.ts already cleared.

import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { comments as commentsTable, cycles, epics, tickets, users } from '@/db/schema';
import type { IssueRow } from '@/lib/issue-model';
import { listIssueRelations } from '@/lib/relations';
import { getTicketById, queryIssues } from '@/lib/tickets';
import type { TimelineComment } from '@/lib/timeline';
import type { McpProject } from '../access';
import type { IssueDetail } from '../contracts';
import {
  commentView,
  descriptionText,
  isFollowUpDue,
  labelList,
  projectRef,
  stateRef,
  summarizeIssue,
  truncate,
  userContentBlock,
  userContentInline,
  userRef,
} from '../format';

export const COMMENTS_DEFAULT = 5;
export const COMMENTS_MAX = 20;
const SUB_ISSUES_MAX = 50;

async function loadRecentComments(
  projectId: string,
  ticketId: string,
  limit: number,
): Promise<{ comments: TimelineComment[]; total: number }> {
  if (limit <= 0) {
    const [row] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(commentsTable)
      .innerJoin(tickets, eq(tickets.id, commentsTable.ticketId))
      .where(and(eq(commentsTable.ticketId, ticketId), eq(tickets.projectId, projectId)));
    return { comments: [], total: row?.total ?? 0 };
  }
  const rows = await db
    .select({
      id: commentsTable.id,
      parentId: commentsTable.parentId,
      body: commentsTable.body,
      createdAt: commentsTable.createdAt,
      editedAt: commentsTable.editedAt,
      authorId: users.id,
      authorName: users.name,
      authorImage: users.image,
      total: sql<number>`count(*) over()::int`,
    })
    .from(commentsTable)
    .innerJoin(tickets, eq(tickets.id, commentsTable.ticketId))
    .leftJoin(users, eq(users.id, commentsTable.authorId))
    .where(and(eq(commentsTable.ticketId, ticketId), eq(tickets.projectId, projectId)))
    .orderBy(desc(commentsTable.createdAt), desc(commentsTable.id))
    .limit(limit);
  const total = rows[0]?.total ?? 0;
  const list: TimelineComment[] = rows.reverse().map((row) => ({
    id: row.id,
    parentId: row.parentId,
    body: row.body,
    createdAt: row.createdAt,
    editedAt: row.editedAt,
    author: row.authorId && row.authorName !== null ? { id: row.authorId, name: row.authorName, image: row.authorImage } : null,
    reactions: [],
  }));
  return { comments: list, total };
}

export async function issueDetail(
  issue: IssueRow,
  project: McpProject,
  viewerId: string,
  commentLimit = COMMENTS_DEFAULT,
): Promise<IssueDetail> {
  const [recentComments, relations, subIssues, parent, cycleRow, epicRow] = await Promise.all([
    loadRecentComments(issue.projectId, issue.id, commentLimit),
    listIssueRelations(issue.projectId, issue.id),
    queryIssues(and(eq(tickets.projectId, issue.projectId), eq(tickets.parentId, issue.id), isNull(tickets.deletedAt)), {
      orderBy: [asc(tickets.ticketNumber)],
      limit: SUB_ISSUES_MAX,
    }),
    issue.parentId ? getTicketById(issue.projectId, issue.parentId) : null,
    issue.cycleId
      ? db
          .select({ id: cycles.id, number: cycles.number, name: cycles.name })
          .from(cycles)
          .where(and(eq(cycles.id, issue.cycleId), eq(cycles.projectId, issue.projectId)))
          .limit(1)
      : [],
    issue.epicId
      ? db
          .select({ id: epics.id, name: epics.name })
          .from(epics)
          .where(and(eq(epics.id, issue.epicId), eq(epics.projectId, issue.projectId)))
          .limit(1)
      : [],
  ]);

  const ref = (row: IssueRow) => ({ id: row.id, key: row.key, title: row.title, state: stateRef(row.state) });
  return {
    ...summarizeIssue(issue, projectRef(project)),
    viewerId,
    description: descriptionText(issue.description),
    creator: issue.creator ? userRef(issue.creator) : null,
    cycle: cycleRow[0] ?? null,
    epic: epicRow[0] ?? null,
    parent: parent && !parent.deletedAt ? { id: parent.id, key: parent.key, title: parent.title } : null,
    subIssues: subIssues.map(ref),
    relations: relations.map((r) => ({ kind: r.kind, issue: ref(r.issue) })),
    comments: recentComments.comments.map(commentView),
    commentCount: recentComments.total,
    archivedAt: issue.archivedAt?.toISOString() ?? null,
    deletedAt: issue.deletedAt?.toISOString() ?? null,
    createdAt: issue.createdAt.toISOString(),
  };
}

const RELATION_TEXT: Record<string, string> = {
  blocks: 'blocks',
  blocked_by: 'blocked by',
  related: 'related to',
  duplicate_of: 'duplicate of',
  duplicated_by: 'duplicated by',
};

export function issueDetailMarkdown(detail: IssueDetail, changes?: string[]): string {
  const lines: string[] = [];
  // Change strings carry titles and names: each is kept inert like any user text.
  if (changes?.length) lines.push(`Updated ${detail.key}: ${changes.map(userContentInline).join('; ')}.`, '');
  lines.push(`# ${detail.key}: ${userContentInline(detail.title)}`);
  const facts = [
    `State: ${userContentInline(detail.state.name)}`,
    `Priority: ${detail.priority}`,
    `Assignee: ${detail.assignee ? userContentInline(detail.assignee.name) : 'Unassigned'}`,
  ];
  if (detail.waitingOn) facts.push(`Waiting on: ${userContentInline(detail.waitingOn.name)}`);
  if (detail.labels.length) facts.push(`Labels: ${labelList(detail.labels)}`);
  if (detail.estimate != null) facts.push(`Estimate: ${detail.estimate}`);
  if (detail.dueDate) facts.push(`Due: ${detail.dueDate}`);
  if (detail.followUp) facts.push(`Follow-up: ${detail.followUp}${isFollowUpDue(detail) ? ' (due)' : ''}`);
  if (detail.cycle) facts.push(`Cycle: ${detail.cycle.number}${detail.cycle.name ? ` (${userContentInline(detail.cycle.name)})` : ''}`);
  if (detail.epic) facts.push(`Epic: ${userContentInline(detail.epic.name)}`);
  if (detail.parent) facts.push(`Parent: ${detail.parent.key}`);
  if (detail.archivedAt) facts.push('Archived');
  if (detail.deletedAt) facts.push('In trash');
  const created = `Created ${detail.createdAt.slice(0, 10)}${detail.creator ? ` by ${userContentInline(detail.creator.name)}` : ''}`;
  lines.push(
    facts.join(' · '),
    `Project: ${userContentInline(detail.project.name)} (key ${detail.project.key}) · ${created} · Updated ${detail.updatedAt.slice(0, 10)} · ${detail.url}`,
  );
  lines.push('', detail.description?.trim() ? `Description:\n${userContentBlock(detail.description)}` : '_No description._');
  if (detail.subIssues.length) {
    lines.push('', '## Sub-issues', ...detail.subIssues.map((s) => `- **${s.key}** ${userContentInline(s.title)} — ${userContentInline(s.state.name)}`));
  }
  if (detail.relations.length) {
    lines.push(
      '',
      '## Relations',
      ...detail.relations.map((r) => `- ${RELATION_TEXT[r.kind] ?? r.kind} **${r.issue.key}** ${userContentInline(r.issue.title)} — ${userContentInline(r.issue.state.name)}`),
    );
  }
  if (detail.commentCount) {
    const shown = detail.comments.length;
    lines.push('', `## Comments (${shown === detail.commentCount ? shown : `last ${shown} of ${detail.commentCount}`})`);
    for (const c of detail.comments) {
      // The id is what add_comment's reply_to takes.
      const reply = c.parentId ? `, reply to ${c.parentId}` : '';
      lines.push(
        `**${c.author ? userContentInline(c.author.name) : 'Deleted user'}** (${c.createdAt.slice(0, 10)}, id ${c.id}${reply}):`,
        userContentBlock(truncate(c.body, 600) ?? ''),
      );
    }
  }
  return lines.join('\n');
}
