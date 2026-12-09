// The issue-detail payload shared by get_issue and the write tools: the issue,
// its newest comments, sub-issues, relations, cycle and epic. Everything is
// read within the issue's own project (listIssueRelations only returns
// relations inside it), which ./access.ts already cleared.

import { and, eq, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import { comments as commentsTable, cycles, epics, issueRelations, tickets, users, workflowStates } from '@/db/schema';
import type { IssueRow } from '@/lib/issue-model';
import { formatIssueKey } from '@/lib/tickets';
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

type RawComment = {
  id: string;
  parentId: string | null;
  body: string;
  createdAt: string | Date;
  editedAt: string | Date | null;
  authorId: string | null;
  authorName: string | null;
  authorImage: string | null;
};

type RawRelation = {
  sourceTicketId: string;
  type: 'blocks' | 'duplicate' | 'related';
  otherId: string;
  otherNumber: number;
  otherTitle: string;
  stateId: string;
  stateName: string;
  stateType: string;
  stateColor: string;
};

type RawSubIssue = {
  id: string;
  number: number;
  title: string;
  stateId: string;
  stateName: string;
  stateType: string;
  stateColor: string;
};

type RawParent = { id: string; number: number; title: string; deletedAt: string | Date | null } | null;
type RawCycle = { id: string; number: number; name: string | null } | null;
type RawEpic = { id: string; name: string } | null;

export interface RawIssueDetailCols {
  commentCount: number;
  comments: RawComment[];
  relations: RawRelation[];
  subIssues: RawSubIssue[];
  parent: RawParent;
  cycle: RawCycle;
  epic: RawEpic;
}

/**
 * Scalar JSON subqueries over `tickets` that load all issue-detail data in the
 * same SQL query as the ticket itself (used by both `issueDetail` and `get_issue`).
 */
export function issueDetailColumns(commentLimit: number) {
  const safeLimit = Math.max(0, Math.min(COMMENTS_MAX, Math.trunc(commentLimit)));
  return {
    commentCount: sql<number>`(select count(*)::int from ${commentsTable} c where c.ticket_id = "ticket"."id")`,
    comments: sql<RawComment[]>`coalesce((
      select json_agg(row_to_json(x)) from (
        select
          c.id as id,
          c.parent_id as "parentId",
          c.body as body,
          c.created_at as "createdAt",
          c.edited_at as "editedAt",
          u.id as "authorId",
          u.name as "authorName",
          u.image as "authorImage"
        from ${commentsTable} c
        left join ${users} u on u.id = c.author_id
        where c.ticket_id = "ticket"."id"
        order by c.created_at desc, c.id desc
        limit ${safeLimit}
      ) x
    ), '[]'::json)`,
    relations: sql<RawRelation[]>`coalesce((
      select json_agg(row_to_json(x)) from (
        select
          ir.ticket_id as "sourceTicketId",
          ir.type as type,
          other_t.id as "otherId",
          other_t.ticket_number as "otherNumber",
          other_t.title as "otherTitle",
          other_ws.id as "stateId",
          other_ws.name as "stateName",
          other_ws.type as "stateType",
          other_ws.color as "stateColor"
        from ${issueRelations} ir
        inner join ${tickets} other_t on other_t.id = case
          when ir.ticket_id = "ticket"."id" then ir.related_ticket_id
          else ir.ticket_id
        end
          and other_t.project_id = "ticket"."project_id"
          and other_t.deleted_at is null
        inner join ${workflowStates} other_ws on other_ws.id = other_t.state_id
        where ir.ticket_id = "ticket"."id" or ir.related_ticket_id = "ticket"."id"
        order by ir.created_at
      ) x
    ), '[]'::json)`,
    subIssues: sql<RawSubIssue[]>`coalesce((
      select json_agg(row_to_json(x)) from (
        select
          sub_t.id as id,
          sub_t.ticket_number as number,
          sub_t.title as title,
          sub_ws.id as "stateId",
          sub_ws.name as "stateName",
          sub_ws.type as "stateType",
          sub_ws.color as "stateColor"
        from ${tickets} sub_t
        inner join ${workflowStates} sub_ws on sub_ws.id = sub_t.state_id
        where sub_t.project_id = "ticket"."project_id"
          and sub_t.parent_id = "ticket"."id"
          and sub_t.deleted_at is null
        order by sub_t.ticket_number asc
        limit ${SUB_ISSUES_MAX}
      ) x
    ), '[]'::json)`,
    parent: sql<RawParent>`case when "ticket"."parent_id" is null then null else (
      select json_build_object('id', p_t.id, 'number', p_t.ticket_number, 'title', p_t.title, 'deletedAt', p_t.deleted_at)
      from ${tickets} p_t
      where p_t.id = "ticket"."parent_id" and p_t.project_id = "ticket"."project_id"
      limit 1
    ) end`,
    cycle: sql<RawCycle>`case when "ticket"."cycle_id" is null then null else (
      select json_build_object('id', cy.id, 'number', cy.number, 'name', cy.name)
      from ${cycles} cy
      where cy.id = "ticket"."cycle_id" and cy.project_id = "ticket"."project_id"
      limit 1
    ) end`,
    epic: sql<RawEpic>`case when "ticket"."epic_id" is null then null else (
      select json_build_object('id', ep.id, 'name', ep.name)
      from ${epics} ep
      where ep.id = "ticket"."epic_id" and ep.project_id = "ticket"."project_id"
      limit 1
    ) end`,
  };
}

function relationKind(type: 'blocks' | 'duplicate' | 'related', isSource: boolean) {
  if (type === 'blocks') return isSource ? ('blocks' as const) : ('blocked_by' as const);
  if (type === 'duplicate') return isSource ? ('duplicate_of' as const) : ('duplicated_by' as const);
  return 'related' as const;
}

export function buildIssueDetail(
  issue: IssueRow,
  project: McpProject,
  viewerId: string,
  raw: RawIssueDetailCols,
): IssueDetail {
  const commentRows = (Array.isArray(raw.comments) ? raw.comments : []).slice().reverse();
  const subIssueRows = Array.isArray(raw.subIssues) ? raw.subIssues : [];
  const relationRows = Array.isArray(raw.relations) ? raw.relations : [];
  const parent = raw.parent ?? null;
  return {
    ...summarizeIssue(issue, projectRef(project)),
    viewerId,
    description: descriptionText(issue.description),
    creator: issue.creator ? userRef(issue.creator) : null,
    cycle: raw.cycle ?? null,
    epic: raw.epic ?? null,
    parent: parent && !parent.deletedAt ? { id: parent.id, key: formatIssueKey(project.key, parent.number), title: parent.title } : null,
    subIssues: subIssueRows.map((row) => ({
      id: row.id,
      key: formatIssueKey(project.key, row.number),
      title: row.title,
      state: stateRef({ id: row.stateId, name: row.stateName, type: row.stateType, color: row.stateColor }),
    })),
    relations: relationRows.map((row) => ({
      kind: relationKind(row.type, row.sourceTicketId === issue.id),
      issue: {
        id: row.otherId,
        key: formatIssueKey(project.key, row.otherNumber),
        title: row.otherTitle,
        state: stateRef({ id: row.stateId, name: row.stateName, type: row.stateType, color: row.stateColor }),
      },
    })),
    comments: commentRows.map((row) =>
      commentView({
        id: row.id,
        parentId: row.parentId,
        body: row.body,
        createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt),
        editedAt: row.editedAt ? (row.editedAt instanceof Date ? row.editedAt : new Date(row.editedAt)) : null,
        author: row.authorId && row.authorName !== null ? { id: row.authorId, name: row.authorName, image: row.authorImage } : null,
        reactions: [],
      }),
    ),
    commentCount: Number(raw.commentCount ?? 0),
    archivedAt: issue.archivedAt?.toISOString() ?? null,
    deletedAt: issue.deletedAt?.toISOString() ?? null,
    createdAt: issue.createdAt.toISOString(),
  };
}

export async function issueDetail(
  issue: IssueRow,
  project: McpProject,
  viewerId: string,
  commentLimit = COMMENTS_DEFAULT,
): Promise<IssueDetail> {
  const [raw] = await db
    .select(issueDetailColumns(commentLimit))
    .from(tickets)
    .where(and(eq(tickets.id, issue.id), eq(tickets.projectId, issue.projectId)))
    .limit(1);
  return buildIssueDetail(
    issue,
    project,
    viewerId,
    raw ?? { commentCount: 0, comments: [], relations: [], subIssues: [], parent: null, cycle: null, epic: null },
  );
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
