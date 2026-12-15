// Full-text issue search across the viewer's projects. Uses the exact
// expressions behind migration 0003's GIN indexes (ticket title+description,
// comment body) so Postgres can use them. Server-only.
//
// Snippets come from ts_headline wrapped in private-use sentinels (never HTML);
// the client splits on them and renders <mark> elements itself.
//
// Queries may carry filter syntax (label:bug assignee:me waiting:me followup:overdue …, parsed by
// lib/issue-filtering); the terms become SQL inside the same membership scope.

import { and, desc, eq, exists, gt, gte, isNotNull, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { db, readBatch } from '@/lib/db';
import { comments, cycles, epics, issueLabels, labels, projectMembers, projects, ticketKeyAliases, tickets, users, workflowStates, workspaces } from '@/db/schema';
import { toDateString, weekRange } from '@/lib/dates';
import {
  SLA_RISK_MS,
  decodeSearchValue,
  parseSearchQuery,
  wantsArchived,
  type DateBounds,
  type DueFilter,
  type SearchTerm,
  type SearchValue,
} from '@/lib/issue-filtering';
import type { IssueRow } from '@/lib/issue-model';
import { stripMentions } from '@/lib/mentions';
import { MARK_END, MARK_START } from '@/lib/search-marks';
import { closedStateType, openStateType } from '@/lib/workflow-server';
import { slaPastDue } from '@/lib/sla-server';
import {
  assigneeUsers,
  creatorUsers,
  issueColumns,
  issueDocument,
  issueLabelsSubquery,
  memberOfIssueProject,
  parseIssueKey,
  toIssueRow,
  waitingOnUsers,
} from '@/lib/tickets';

const MAX_QUERY = 200;
const LIMIT = 50;
const HEADLINE = `StartSel=${MARK_START}, StopSel=${MARK_END}`;
const SNIPPET = `${HEADLINE}, MaxWords=24, MinWords=8, MaxFragments=2, FragmentDelimiter=" … "`;

export interface SearchOptions {
  projectId?: string | null;
  /** Narrows the viewer's projects to these (callers with their own visibility rule, e.g. MCP's D8). */
  projectIds?: string[];
  /** Exclude projects whose workspace disallows AI connectors (MCP D8, enforced in SQL). */
  requireAiConnectors?: boolean;
  /** Run ts_headline on matched titles (default true; MCP text output uses raw title). */
  highlightTitle?: boolean;
  /** Join the creator user row (default true; MCP summaries don't display creator). */
  includeCreator?: boolean;
  includeArchived?: boolean;
  /** Max results to return (clamped to 1..50; default 50). */
  limit?: number;
}

export interface SearchResult {
  issue: IssueRow;
  /** Project display name (populated when loaded via the single-query path). */
  projectName?: string;
  /** Title with MARK_START/MARK_END around matched terms. */
  title: string;
  /** Description or comment excerpt with marks; null when nothing matched there. */
  snippet: { source: 'description' | 'comment'; text: string } | null;
  exactKey: boolean;
}

// ---------------------------------------------------------------------------
// Query syntax → SQL. Every condition is a plain predicate or a correlated
// EXISTS on `ticket` columns, so it composes with any query selecting from
// tickets (the full-text queries, the comment join, queryIssues).
// ---------------------------------------------------------------------------

const inJsonList = (column: AnyPgColumn, values: string[]) =>
  sql`${column} = any(array(select json_array_elements_text(${JSON.stringify(values)}::json)))`;
const FALSE = sql`false`;
const lower = (value: string) => value.toLowerCase();
const contains = (column: AnyPgColumn, value: string) =>
  sql`position(${lower(value)} in lower(${column})) > 0`;

function stateWhere(where: SQL): SQL {
  return exists(
    db
      .select({ one: sql`1` })
      .from(workflowStates)
      .where(and(eq(workflowStates.id, tickets.stateId), where)),
  );
}

const openState = () => stateWhere(openStateType());

/**
 * A due-date / follow-up word or explicit bounds on a date column. "Today" is
 * the server's calendar date; `overdue` = before today and open. Shared with
 * the REST / GraphQL issue list (lib/issue-list).
 */
export function dateWhere(column: AnyPgColumn, due: DueFilter | DateBounds | null, now: Date): SQL {
  if (due === null) return FALSE;
  if (typeof due === 'object') {
    return and(
      isNotNull(column),
      due.from === undefined ? undefined : gte(column, due.from),
      due.to === undefined ? undefined : lte(column, due.to),
    )!;
  }
  const today = toDateString(now);
  switch (due) {
    case 'none':
      return isNull(column);
    case 'overdue':
      return and(lt(column, today), openState())!;
    case 'today':
      return eq(column, today);
    case 'thisWeek':
    case 'nextWeek': {
      const [start, end] = weekRange(today, due === 'thisWeek' ? 0 : 1);
      return and(gte(column, start), lte(column, end))!;
    }
    default:
      return FALSE;
  }
}

function userWhere(
  column: AnyPgColumn,
  decoded: Extract<SearchValue, { key: 'assignee' | 'creator' | 'waiting' }>,
  userId: string,
): SQL {
  if (decoded.value === 'me') return eq(column, userId);
  if (decoded.value === 'none') return isNull(column);
  const value = decoded.raw;
  return exists(
    db
      .select({ one: sql`1` })
      .from(users)
      .where(and(eq(users.id, column), or(eq(users.id, value), contains(users.name, value)))),
  );
}

function valueCondition(decoded: SearchValue, userId: string, now: Date): SQL {
  switch (decoded.key) {
    case 'is': {
      const is = decoded.value;
      if (is === 'open') return openState();
      if (is === 'closed') return stateWhere(closedStateType());
      if (is === 'completed' || is === 'canceled') return stateWhere(eq(workflowStates.type, is));
      if (is === 'archived') return isNotNull(tickets.archivedAt);
      return FALSE;
    }
    case 'status':
      return stateWhere(contains(workflowStates.name, decoded.raw));
    case 'type': {
      const type = decoded.value;
      return type ? stateWhere(eq(workflowStates.type, type)) : FALSE;
    }
    case 'assignee':
      return userWhere(tickets.assigneeId, decoded, userId);
    case 'creator':
      return userWhere(tickets.creatorId, decoded, userId);
    case 'waiting':
      return userWhere(tickets.waitingOnId, decoded, userId);
    case 'priority': {
      const priority = decoded.value;
      return priority ? eq(tickets.priority, priority) : FALSE;
    }
    case 'label':
      if (decoded.value === 'none') {
        return sql`not ${exists(db.select({ one: sql`1` }).from(issueLabels).where(eq(issueLabels.ticketId, tickets.id)))}`;
      }
      return exists(
        db
          .select({ one: sql`1` })
          .from(issueLabels)
          .innerJoin(labels, eq(issueLabels.labelId, labels.id))
          .where(and(eq(issueLabels.ticketId, tickets.id), sql`lower(${labels.name}) = ${decoded.value}`)),
      );
    case 'project':
      return exists(
        db
          .select({ one: sql`1` })
          .from(projects)
          .where(
            and(
              eq(projects.id, tickets.projectId),
              or(sql`lower(${projects.ticketKey}) = ${decoded.value}`, sql`lower(${projects.name}) = ${decoded.value}`),
            ),
          ),
      );
    case 'cycle': {
      const word = decoded.value;
      if (word === null) return FALSE;
      if (word === 'none') return isNull(tickets.cycleId);
      const where =
        typeof word === 'number'
          ? eq(cycles.number, word)
          : word === 'current'
            ? and(lte(cycles.startsAt, now), gt(cycles.endsAt, now), isNull(cycles.completedAt))
            : word === 'next'
              ? gt(cycles.startsAt, now)
              : or(lte(cycles.endsAt, now), isNotNull(cycles.completedAt));
      return exists(db.select({ one: sql`1` }).from(cycles).where(and(eq(cycles.id, tickets.cycleId), where)));
    }
    case 'epic':
      if (decoded.value === 'none') return isNull(tickets.epicId);
      return exists(
        db
          .select({ one: sql`1` })
          .from(epics)
          .where(and(eq(epics.id, tickets.epicId), contains(epics.name, decoded.raw))),
      );
    case 'due':
      return dateWhere(tickets.dueDate, decoded.value, now);
    case 'followup':
      return dateWhere(tickets.followUp, decoded.value, now);
    case 'created':
    case 'updated': {
      const range = decoded.value;
      if (!range) return FALSE;
      const column = decoded.key === 'created' ? tickets.createdAt : tickets.updatedAt;
      return and(
        range.after === undefined ? undefined : gte(column, new Date(range.after)),
        range.before === undefined ? undefined : lt(column, new Date(range.before)),
      )!;
    }
    case 'sla': {
      const sla = decoded.value;
      switch (sla) {
        case 'breached':
          return or(isNotNull(tickets.slaBreachedAt), and(slaPastDue(now), openState()))!;
        case 'risk':
          return and(
            isNull(tickets.slaBreachedAt),
            gt(tickets.slaDueAt, now),
            lt(tickets.slaDueAt, new Date(now.getTime() + SLA_RISK_MS)),
            openState(),
          )!;
        case 'none':
          return isNull(tickets.slaDueAt);
        case 'any':
          return isNotNull(tickets.slaDueAt);
        default:
          return FALSE;
      }
    }
  }
}

/** SQL for parsed query terms (AND of terms; values any-of; `-` negates). */
export function searchTermConditions(terms: SearchTerm[], userId: string, now = new Date()): SQL[] {
  return terms.map((term) => {
    const any = or(...term.values.map((value) => valueCondition(decodeSearchValue(term.key, value, now.getTime()), userId, now)))!;
    // coalesce: a NULL comparison (e.g. no due date) must not survive negation as NULL.
    return term.negate ? sql`not coalesce((${any}), false)` : any;
  });
}

const commentDocument = sql`${comments.searchVector}`;

function hasMark(text: string | null): text is string {
  return !!text && text.includes(MARK_START);
}

export async function searchIssues(
  userId: string,
  rawQuery: string,
  options: SearchOptions = {},
): Promise<SearchResult[]> {
  const parsed = parseSearchQuery(rawQuery.trim().slice(0, MAX_QUERY));
  const q = parsed.text.trim();
  if (!q && parsed.terms.length === 0) return [];
  if (options.projectIds && options.projectIds.length === 0) return [];

  // Shared scope: the viewer's projects, never trashed, archived only on
  // request (the toggle or `is:archived`), plus the query's filter terms.
  const membershipScope = options.requireAiConnectors
    ? exists(
        db
          .select({ one: sql`1` })
          .from(projectMembers)
          .innerJoin(projects, eq(projects.id, projectMembers.projectId))
          .leftJoin(workspaces, eq(projects.workspaceId, workspaces.id))
          .where(
            and(
              eq(projectMembers.projectId, tickets.projectId),
              eq(projectMembers.userId, userId),
              or(isNull(projects.workspaceId), eq(workspaces.aiConnectorsAllowed, true)),
            ),
          ),
      )
    : memberOfIssueProject(userId);
  const scope: SQL[] = [membershipScope, isNull(tickets.deletedAt)];
  if (!options.includeArchived && !wantsArchived(parsed.terms)) scope.push(isNull(tickets.archivedAt));
  if (options.projectId) scope.push(eq(tickets.projectId, options.projectId));
  if (options.projectIds) scope.push(inJsonList(tickets.projectId, options.projectIds));
  scope.push(...searchTermConditions(parsed.terms, userId));

  const cap = options.limit ? Math.max(1, Math.min(LIMIT, options.limit)) : LIMIT;

  // Filters only (`assignee:me is:open`): list the matches, recently updated first.
  if (!q) {
    const rows = await db
      .select({ ...issueColumns, labels: issueLabelsSubquery, projectName: projects.name })
      .from(tickets)
      .innerJoin(projects, eq(tickets.projectId, projects.id))
      .innerJoin(workflowStates, eq(tickets.stateId, workflowStates.id))
      .leftJoin(assigneeUsers, eq(tickets.assigneeId, assigneeUsers.id))
      .leftJoin(creatorUsers, eq(tickets.creatorId, creatorUsers.id))
      .leftJoin(waitingOnUsers, eq(tickets.waitingOnId, waitingOnUsers.id))
      .where(and(...scope))
      .orderBy(desc(tickets.updatedAt))
      .limit(cap);
    return rows.map((row) => {
      const issue = toIssueRow(row, Array.isArray(row.labels) ? row.labels : []);
      return { issue, projectName: row.projectName, title: issue.title, snippet: null, exactKey: false };
    });
  }
  const query = sql`websearch_to_tsquery('english', ${q})`;

  // Single-query fast path: compute tsquery ONCE in a CTE, rank + combine +
  // limit FIRST using stored search_vector columns, then run ts_headline and
  // hydrate full IssueRows + labels only on the final `<= cap` winners.
  const key = parseIssueKey(q);
  if (!key) {
    const tsqCte = db.$with('search_q').as(db.select({ tsq: query.as('tsq') }).from(sql`(values (1)) as _one`));
    const allowedCte = db.$with('allowed_projects').as(
      options.requireAiConnectors
        ? db
            .select({ projectId: projectMembers.projectId })
            .from(projectMembers)
            .innerJoin(projects, eq(projects.id, projectMembers.projectId))
            .leftJoin(workspaces, eq(projects.workspaceId, workspaces.id))
            .where(
              and(
                eq(projectMembers.userId, userId),
                or(isNull(projects.workspaceId), eq(workspaces.aiConnectorsAllowed, true)),
              ),
            )
        : db
            .select({ projectId: projectMembers.projectId })
            .from(projectMembers)
            .where(eq(projectMembers.userId, userId)),
    );
    const tsq = sql`(select "tsq" from "search_q")`;
    const cteScope: SQL[] = [
      sql`${tickets.projectId} in (select "project_id" from "allowed_projects")`,
      ...scope.slice(1),
    ];
    const issueHits = db
      .select({
        id: tickets.id,
        irank: sql<number>`ts_rank(${issueDocument}, ${tsq})`.as('irank'),
      })
      .from(tickets)
      .where(and(sql`${issueDocument} @@ ${tsq}`, ...cteScope))
      .orderBy(sql`"irank" desc`)
      .limit(cap)
      .as('issue_hits');
    const commentHits = db
      .selectDistinctOn([comments.ticketId], {
        id: comments.ticketId,
        crank: sql<number>`ts_rank(${commentDocument}, ${tsq})`.as('crank'),
        body: comments.body,
      })
      .from(comments)
      .innerJoin(tickets, eq(comments.ticketId, tickets.id))
      .where(and(sql`${commentDocument} @@ ${tsq}`, ...cteScope))
      .orderBy(comments.ticketId, sql`"crank" desc`)
      .as('comment_hits');
    const commentTop = db
      .select({
        id: commentHits.id,
        crank: sql<number>`"comment_hits"."crank"`.as('crank'),
        body: commentHits.body,
      })
      .from(commentHits)
      .orderBy(sql`"comment_hits"."crank" desc`)
      .limit(cap)
      .as('comment_top');
    const combined = db
      .select({
        id: sql<string>`coalesce(${issueHits.id}, ${commentTop.id})`.as('hit_id'),
        rank: sql<number>`greatest(coalesce("issue_hits"."irank", 0), coalesce("comment_top"."crank", 0))`.as('hit_rank'),
        fromIssue: sql<boolean>`${issueHits.id} is not null`.as('hit_from_issue'),
        cmtBody: sql<string | null>`"comment_top"."body"`.as('hit_cmt_body'),
      })
      .from(issueHits)
      .fullJoin(commentTop, eq(issueHits.id, commentTop.id))
      .orderBy(sql`greatest(coalesce("issue_hits"."irank", 0), coalesce("comment_top"."crank", 0)) desc`)
      .limit(cap)
      .as('combined');

    const withCreator = options.includeCreator !== false;
    const baseSelect = {
      ...issueColumns,
      ...(withCreator
        ? {}
        : {
            creatorId: sql<string | null>`null`,
            creatorName: sql<string | null>`null`,
            creatorImage: sql<string | null>`null`,
          }),
      labels: issueLabelsSubquery,
      projectName: projects.name,
      hlTitle:
        options.highlightTitle === false
          ? sql<string | null>`null`
          : sql<string | null>`case when "combined"."hit_from_issue" then ts_headline('english', ${tickets.title}, ${tsq}, ${`${HEADLINE}, HighlightAll=true`}) else null end`,
      descSnippet: sql<string | null>`case when "combined"."hit_from_issue" and ${tickets.description} is not null then ts_headline('english', ${tickets.description}, ${tsq}, ${SNIPPET}) else null end`,
      cmtSnippet: sql<string | null>`case when "combined"."hit_cmt_body" is not null then ts_headline('english', "combined"."hit_cmt_body", ${tsq}, ${SNIPPET}) else null end`,
    };
    const baseQuery = db
      .with(tsqCte, allowedCte)
      .select(baseSelect)
      .from(combined)
      .innerJoin(tickets, sql`${tickets.id} = "combined"."hit_id"`)
      .innerJoin(projects, eq(tickets.projectId, projects.id))
      .innerJoin(workflowStates, eq(tickets.stateId, workflowStates.id))
      .leftJoin(assigneeUsers, eq(tickets.assigneeId, assigneeUsers.id))
      .leftJoin(waitingOnUsers, eq(tickets.waitingOnId, waitingOnUsers.id));
    const rows = await (withCreator
      ? baseQuery.leftJoin(creatorUsers, eq(tickets.creatorId, creatorUsers.id))
      : baseQuery
    ).orderBy(sql`"combined"."hit_rank" desc`);

    return rows.map((row) => {
      const issue = toIssueRow(row, Array.isArray(row.labels) ? row.labels : []);
      const snippet: SearchResult['snippet'] = hasMark(row.descSnippet)
        ? { source: 'description', text: stripMentions(row.descSnippet) }
        : hasMark(row.cmtSnippet)
          ? { source: 'comment', text: stripMentions(row.cmtSnippet) }
          : null;
      return {
        issue,
        projectName: row.projectName,
        title: row.hlTitle ?? issue.title,
        snippet,
        exactKey: false,
      };
    });
  }

  // Exact-key search path (e.g. "WEB-123"): also matches ticket key directly.
  const issueHits = db
    .select({
      id: tickets.id,
      title: tickets.title,
      description: tickets.description,
      rank: sql<number>`ts_rank(${issueDocument}, ${query})`.as('rank'),
    })
    .from(tickets)
    .where(and(sql`${issueDocument} @@ ${query}`, ...scope))
    .orderBy(sql`ts_rank(${issueDocument}, ${query}) desc`)
    .limit(cap)
    .as('issue_hits');
  const issueMatches = db
    .select({
      id: issueHits.id,
      rank: issueHits.rank,
      title: sql<string>`ts_headline('english', ${issueHits.title}, ${query}, ${`${HEADLINE}, HighlightAll=true`})`,
      snippet: sql<string | null>`case when ${issueHits.description} is null then null else ts_headline('english', ${issueHits.description}, ${query}, ${SNIPPET}) end`,
    })
    .from(issueHits);

  const commentHits = db
    .selectDistinctOn([comments.ticketId], {
      id: comments.ticketId,
      rank: sql<number>`ts_rank(${commentDocument}, ${query})`.as('rank'),
      body: comments.body,
    })
    .from(comments)
    .innerJoin(tickets, eq(comments.ticketId, tickets.id))
    .where(and(sql`${commentDocument} @@ ${query}`, ...scope))
    .orderBy(comments.ticketId, sql`ts_rank(${commentDocument}, ${query}) desc`)
    .as('comment_hits');
  const commentMatches = db
    .select({
      id: commentHits.id,
      rank: commentHits.rank,
      snippet: sql<string>`ts_headline('english', ${commentHits.body}, ${query}, ${SNIPPET})`,
    })
    .from(commentHits)
    .orderBy(desc(commentHits.rank))
    .limit(cap);

  // Prefer the live key if its prefix has since been reused. Moved issues
  // remain searchable under old keys, subject to the same scope as any hit.
  const direct = and(sql`upper(${projects.ticketKey}) = ${key.prefix}`, eq(tickets.ticketNumber, key.number))!;
  const alias = db.select({ id: ticketKeyAliases.ticketId }).from(ticketKeyAliases)
    .where(eq(ticketKeyAliases.key, `${key.prefix}-${key.number}`));
  const keyMatch = db
    .select({ id: tickets.id })
    .from(tickets)
    .innerJoin(projects, eq(tickets.projectId, projects.id))
    .where(and(or(direct, sql`${tickets.id} in (${alias})`), ...scope))
    .orderBy(desc(direct))
    .limit(1);
  const [issueRows, commentRows, keyRows] = await readBatch([issueMatches, commentMatches, keyMatch]);

  // Merge: exact key first, then by best rank (title/description or comment).
  const merged = new Map<
    string,
    { rank: number; title: string | null; snippet: SearchResult['snippet']; exactKey: boolean }
  >();
  for (const row of issueRows) {
    merged.set(row.id, {
      rank: Number(row.rank),
      title: row.title,
      snippet: hasMark(row.snippet) ? { source: 'description', text: stripMentions(row.snippet) } : null,
      exactKey: false,
    });
  }
  for (const row of commentRows) {
    const existing = merged.get(row.id);
    const snippet = hasMark(row.snippet)
      ? { source: 'comment' as const, text: stripMentions(row.snippet) }
      : null;
    if (existing) {
      existing.rank = Math.max(existing.rank, Number(row.rank));
      existing.snippet ??= snippet;
    } else {
      merged.set(row.id, { rank: Number(row.rank), title: null, snippet, exactKey: false });
    }
  }
  for (const row of keyRows) {
    const existing = merged.get(row.id);
    if (existing) existing.exactKey = true;
    else merged.set(row.id, { rank: Infinity, title: null, snippet: null, exactKey: true });
  }
  if (merged.size === 0) return [];

  const hydratedRows = await db
    .select({ ...issueColumns, labels: issueLabelsSubquery, projectName: projects.name })
    .from(tickets)
    .innerJoin(projects, eq(tickets.projectId, projects.id))
    .innerJoin(workflowStates, eq(tickets.stateId, workflowStates.id))
    .leftJoin(assigneeUsers, eq(tickets.assigneeId, assigneeUsers.id))
    .leftJoin(creatorUsers, eq(tickets.creatorId, creatorUsers.id))
    .leftJoin(waitingOnUsers, eq(tickets.waitingOnId, waitingOnUsers.id))
    // The issue may have moved, been archived or gone to trash between reads.
    .where(and(inJsonList(tickets.id, [...merged.keys()]), ...scope));
  return hydratedRows
    .map((row) => {
      const issue = toIssueRow(row, Array.isArray(row.labels) ? row.labels : []);
      const hit = merged.get(issue.id)!;
      const result: SearchResult = {
        issue,
        projectName: row.projectName,
        title: hit.title ?? issue.title,
        snippet: hit.snippet,
        exactKey: hit.exactKey,
      };
      return { result, rank: hit.rank };
    })
    .sort((a, b) => Number(b.result.exactKey) - Number(a.result.exactKey) || b.rank - a.rank)
    .slice(0, cap)
    .map(({ result }) => result);
}
