// Issue read DAL. queryIssues is the one way to load IssueRows: rows + labels in
// a single neon-http batch. It does NOT authorize — pass a `where` that does
// (memberOfIssueProject) or check membership first. getProjectIssues authorizes
// itself; getTicketById / getIssueByKey trust projectId (callers check first).

import { cache } from '@/lib/kit/request';
import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { alias, type AnyPgColumn } from 'drizzle-orm/pg-core';

import { db, readBatch } from '@/lib/db';
import {
  attachments, comments, githubPullRequests,
  issueLabels,
  labels,
  projects,
  ticketKeyAliases,
  tickets,
  users,
  workflowStates,
} from '@/db/schema';
import type { IssueLabel, IssueRow } from '@/lib/issue-model';
import { projectMemberOf } from '@/lib/project-access';

/**
 * Precomputed full-text document of an issue (stored generated tsvector column
 * with GIN index `ticket_search_vector_idx`, migration 0015).
 */
export const issueDocument = sql`${tickets.searchVector}`;

/** Join aliases, exported so callers can filter/sort on them in `where`/`orderBy`. */
export const assigneeUsers = alias(users, 'assignee');
export const creatorUsers = alias(users, 'creator');
export const waitingOnUsers = alias(users, 'waiting_on');

export const issueColumns = {
  id: tickets.id,
  projectId: tickets.projectId,
  ticketKey: projects.ticketKey,
  number: tickets.ticketNumber,
  title: tickets.title,
  description: tickets.description,
  stateId: tickets.stateId,
  stateName: workflowStates.name,
  stateType: workflowStates.type,
  stateColor: workflowStates.color,
  statePosition: workflowStates.position,
  stateDescription: workflowStates.description,
  priority: tickets.priority,
  estimate: tickets.estimate,
  startDate: tickets.startDate,
  dueDate: tickets.dueDate,
  followUp: tickets.followUp,
  slaDueAt: tickets.slaDueAt,
  slaBreachedAt: tickets.slaBreachedAt,
  stateChangedAt: tickets.stateChangedAt,
  parentId: tickets.parentId,
  sortOrder: tickets.sortOrder,
  cycleId: tickets.cycleId,
  epicId: tickets.epicId,
  milestoneId: tickets.milestoneId,
  githubBranch: tickets.githubBranch,
  startedAt: tickets.startedAt,
  completedAt: tickets.completedAt,
  canceledAt: tickets.canceledAt,
  archivedAt: tickets.archivedAt,
  deletedAt: tickets.deletedAt,
  createdAt: tickets.createdAt,
  updatedAt: tickets.updatedAt,
  assigneeId: assigneeUsers.id,
  assigneeName: assigneeUsers.name,
  assigneeImage: assigneeUsers.image,
  creatorId: creatorUsers.id,
  creatorName: creatorUsers.name,
  creatorImage: creatorUsers.image,
  waitingOnId: waitingOnUsers.id,
  waitingOnName: waitingOnUsers.name,
  waitingOnImage: waitingOnUsers.image,
};

// PostgreSQL's inserting transaction identifies the row version, including
// changes within one millisecond. Only used between planning and committing
// a write, never persisted or exposed in IssueRow.
export const ticketVersion = sql<string>`${tickets}.xmin::text`;
export type IssueSelectRow = Omit<Awaited<ReturnType<typeof selectIssueRows>>[number], 'version'>;

export interface QueryIssuesOptions {
  /** Default: newest first (createdAt desc, then number desc). */
  orderBy?: (SQL | AnyPgColumn)[];
  limit?: number;
  offset?: number;
}

// Both queries share this join chain, so any `where` over tickets, projects,
// workflowStates, assigneeUsers, creatorUsers or waitingOnUsers is valid in either.
function selectIssueRows(where: SQL | undefined, opts: QueryIssuesOptions = {}) {
  let query = db
    .select({ ...issueColumns, version: ticketVersion })
    .from(tickets)
    .innerJoin(projects, eq(tickets.projectId, projects.id))
    .innerJoin(workflowStates, eq(tickets.stateId, workflowStates.id))
    .leftJoin(assigneeUsers, eq(tickets.assigneeId, assigneeUsers.id))
    .leftJoin(creatorUsers, eq(tickets.creatorId, creatorUsers.id))
    .leftJoin(waitingOnUsers, eq(tickets.waitingOnId, waitingOnUsers.id))
    .where(where)
    .orderBy(...(opts.orderBy ?? [desc(tickets.createdAt), desc(tickets.ticketNumber)]))
    .$dynamic();
  if (opts.limit !== undefined) query = query.limit(opts.limit);
  if (opts.offset !== undefined) query = query.offset(opts.offset);
  return query;
}

function selectIssueIds(where: SQL | undefined, opts: QueryIssuesOptions) {
  let query = db
    .select({ id: tickets.id })
    .from(tickets)
    .innerJoin(projects, eq(tickets.projectId, projects.id))
    .innerJoin(workflowStates, eq(tickets.stateId, workflowStates.id))
    .leftJoin(assigneeUsers, eq(tickets.assigneeId, assigneeUsers.id))
    .leftJoin(creatorUsers, eq(tickets.creatorId, creatorUsers.id))
    .leftJoin(waitingOnUsers, eq(tickets.waitingOnId, waitingOnUsers.id))
    .where(where)
    .orderBy(...(opts.orderBy ?? [desc(tickets.createdAt), desc(tickets.ticketNumber)]))
    .$dynamic();
  if (opts.limit !== undefined) query = query.limit(opts.limit);
  if (opts.offset !== undefined) query = query.offset(opts.offset);
  return query;
}

export function toIssueRow(row: IssueSelectRow, issueLabelsList: IssueLabel[] = []): IssueRow {
  return {
    id: row.id,
    projectId: row.projectId,
    key: formatIssueKey(row.ticketKey, row.number),
    number: row.number,
    title: row.title,
    description: row.description,
    stateId: row.stateId,
    state: {
      id: row.stateId,
      name: row.stateName,
      type: row.stateType,
      color: row.stateColor,
      position: row.statePosition,
      description: row.stateDescription,
    },
    priority: row.priority,
    estimate: row.estimate,
    startDate: row.startDate,
    dueDate: row.dueDate,
    slaDueAt: row.slaDueAt,
    slaBreachedAt: row.slaBreachedAt,
    stateChangedAt: row.stateChangedAt,
    assignee: row.assigneeId
      ? { id: row.assigneeId, name: row.assigneeName ?? '', image: row.assigneeImage }
      : null,
    waitingOn: row.waitingOnId
      ? { id: row.waitingOnId, name: row.waitingOnName ?? '', image: row.waitingOnImage }
      : null,
    followUp: row.followUp,
    creator: row.creatorId
      ? { id: row.creatorId, name: row.creatorName ?? '', image: row.creatorImage }
      : null,
    labels: issueLabelsList,
    parentId: row.parentId,
    sortOrder: row.sortOrder,
    cycleId: row.cycleId,
    epicId: row.epicId,
    milestoneId: row.milestoneId,
    githubBranch: row.githubBranch,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    canceledAt: row.canceledAt,
    archivedAt: row.archivedAt,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Map rows to IssueRows while interning repeated state, user, and label objects
 * within the result set so SvelteKit's `devalue` serializer emits compact
 * back-references instead of duplicating identical objects per row.
 */
function mapIssueRowsInterned(rows: (IssueSelectRow & Pick<IssueRow, 'commentCount' | 'coverId' | 'latestPr'> & { labels: IssueLabel[] | null })[]): IssueRow[] {
  const states = new Map<string, IssueRow['state']>();
  const userRefs = new Map<string, NonNullable<IssueRow['assignee']>>();
  const labelRefs = new Map<string, IssueLabel>();
  const emptyLabels: IssueLabel[] = [];

  const getUser = (id: string | null, name: string | null, image: string | null) => {
    if (!id) return null;
    let u = userRefs.get(id);
    if (!u) userRefs.set(id, (u = { id, name: name ?? '', image }));
    return u;
  };

  return rows.map((row) => {
    let state = states.get(row.stateId);
    if (!state) {
      state = {
        id: row.stateId,
        name: row.stateName,
        type: row.stateType,
        color: row.stateColor,
        position: row.statePosition,
        description: row.stateDescription,
      };
      states.set(row.stateId, state);
    }
    const rawLabels = Array.isArray(row.labels) && row.labels.length > 0 ? row.labels : null;
    const internedLabels = rawLabels
      ? rawLabels.map((l) => {
          let cached = labelRefs.get(l.id);
          if (!cached) labelRefs.set(l.id, (cached = l));
          return cached;
        })
      : emptyLabels;
    return {
      id: row.id,
      projectId: row.projectId,
      key: formatIssueKey(row.ticketKey, row.number),
      number: row.number,
      title: row.title,
      description: row.description,
      stateId: row.stateId,
      state,
      priority: row.priority,
      estimate: row.estimate,
      startDate: row.startDate,
      dueDate: row.dueDate,
      slaDueAt: row.slaDueAt,
      slaBreachedAt: row.slaBreachedAt,
      stateChangedAt: row.stateChangedAt,
      assignee: getUser(row.assigneeId, row.assigneeName, row.assigneeImage),
      waitingOn: getUser(row.waitingOnId, row.waitingOnName, row.waitingOnImage),
      followUp: row.followUp,
      creator: getUser(row.creatorId, row.creatorName, row.creatorImage),
      labels: internedLabels,
      commentCount: row.commentCount,
      coverId: row.coverId,
      latestPr: row.latestPr,
      parentId: row.parentId,
      sortOrder: row.sortOrder,
      cycleId: row.cycleId,
      epicId: row.epicId,
      milestoneId: row.milestoneId,
      githubBranch: row.githubBranch,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      canceledAt: row.canceledAt,
      archivedAt: row.archivedAt,
      deletedAt: row.deletedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

/**
 * Protect a dependent write against a move, purge or soft delete after
 * validation. The caller handles SQLSTATE 22012 as a stale reference.
 * Use update mode when replacing a set of dependent rows (reminders).
 */
export function lockLiveIssue(projectId: string, id: string, mode: 'share' | 'update' = 'share') {
  return db.execute(sql`
    select 1 / (case when exists (
      select 1 from ${tickets}
      where ${tickets.id} = ${id} and ${tickets.projectId} = ${projectId}
        and ${tickets.deletedAt} is null for ${sql.raw(mode)}
    ) then 1 else 0 end) as ok
  `);
}

/**
 * The two queries behind queryIssues, for callers that want to fold an issue
 * read into their own db.batch. Merge the results with mergeIssueRows.
 */
export function issueQueries(where: SQL | undefined, opts: QueryIssuesOptions = {}) {
  return [
    selectIssueRows(where, opts),
    db
      .select({
        ticketId: issueLabels.ticketId,
        id: labels.id,
        name: labels.name,
        color: labels.color,
      })
      .from(issueLabels)
      .innerJoin(labels, eq(issueLabels.labelId, labels.id))
      .where(inArray(issueLabels.ticketId, selectIssueIds(where, opts)))
      .orderBy(labels.name),
  ] as const;
}

export function mergeIssueRows(
  rows: IssueSelectRow[],
  labelRows: (IssueLabel & { ticketId: string })[],
): IssueRow[] {
  const byTicket = new Map<string, IssueLabel[]>();
  for (const { ticketId, ...label } of labelRows) {
    const list = byTicket.get(ticketId);
    if (list) list.push(label);
    else byTicket.set(ticketId, [label]);
  }
  return rows.map((row) => toIssueRow(row, byTicket.get(row.id)));
}

export const issueLabelsSubquery = sql<IssueLabel[]>`coalesce(
  (
    select json_agg(
      json_build_object('id', ${labels.id}, 'name', ${labels.name}, 'color', ${labels.color})
      order by ${labels.name}
    )
    from ${issueLabels}
    inner join ${labels} on ${labels.id} = ${issueLabels.labelId}
    where ${issueLabels.ticketId} = ${tickets.id}
  ),
  '[]'::json
)`;

/**
 * Load IssueRows matching `where` (rows + their labels, ONE SQL query / round trip).
 * Does not authorize and does not exclude archived/deleted issues — say so in
 * `where` (e.g. activeIssue(), memberOfIssueProject(userId)).
 */
export async function queryIssues(
  where: SQL | undefined,
  opts: QueryIssuesOptions = {},
): Promise<IssueRow[]> {
  let query = db
    .select({ ...issueColumns, labels: issueLabelsSubquery })
    .from(tickets)
    .innerJoin(projects, eq(tickets.projectId, projects.id))
    .innerJoin(workflowStates, eq(tickets.stateId, workflowStates.id))
    .leftJoin(assigneeUsers, eq(tickets.assigneeId, assigneeUsers.id))
    .leftJoin(creatorUsers, eq(tickets.creatorId, creatorUsers.id))
    .leftJoin(waitingOnUsers, eq(tickets.waitingOnId, waitingOnUsers.id))
    .where(where)
    .orderBy(...(opts.orderBy ?? [desc(tickets.createdAt), desc(tickets.ticketNumber)]))
    .$dynamic();
  if (opts.limit !== undefined) query = query.limit(opts.limit);
  if (opts.offset !== undefined) query = query.offset(opts.offset);
  const rows = await query;
  return mapIssueRowsInterned(rows);
}

/**
 * `userId` is a member of the issue's project. Use it in a queryIssues `where`
 * to authorize cross-project reads (My Issues, search).
 */
export function memberOfIssueProject(userId: string): SQL {
  return projectMemberOf(tickets.projectId, userId);
}

/** Active (not archived, not deleted) issues — the default list scope. */
export function activeIssue(): SQL {
  return and(isNull(tickets.archivedAt), isNull(tickets.deletedAt))!;
}

/**
 * The project's active issues (sub-issues included), membership-gated in SQL:
 * a non-member gets []. Uses a single pre-aggregated label LEFT JOIN scoped to
 * `projectId` instead of one correlated subquery per row. Memoized per request.
 */
export const getProjectIssues = cache(
  async (projectId: string, userId: string): Promise<IssueRow[]> => {
    if (!projectId || !userId) return [];
    const projectLabels = db
      .select({
        ticketId: issueLabels.ticketId,
        labels: sql<IssueLabel[]>`json_agg(
          json_build_object('id', ${labels.id}, 'name', ${labels.name}, 'color', ${labels.color})
          order by ${labels.name}
        )`.as('ticket_labels'),
      })
      .from(issueLabels)
      .innerJoin(labels, eq(labels.id, issueLabels.labelId))
      .where(eq(labels.projectId, projectId))
      .groupBy(issueLabels.ticketId)
      .as('proj_labels');

    const rows = await db
      .select({
        ...issueColumns,
        // Indexed lookups under the same membership gate. Never fetch file bytes here.
        commentCount: sql<number>`(select count(*)::int from ${comments} where ticket_id = ${tickets.id})`,
        coverId: sql<string | null>`(select id from ${attachments} where ticket_id = ${tickets.id}
          and kind = 'file' and content_type in ('image/png','image/jpeg','image/webp','image/avif','image/gif')
          order by created_at desc, id limit 1)`,
        latestPr: sql<IssueRow['latestPr']>`(select json_build_object('number', number, 'state', state, 'draft', draft)
          from ${githubPullRequests} where ticket_id = ${tickets.id} and project_id = ${tickets.projectId}
          order by updated_at desc, id limit 1)`,
        labels: sql<IssueLabel[]>`coalesce("proj_labels"."ticket_labels", '[]'::json)`,
      })
      .from(tickets)
      .innerJoin(projects, eq(tickets.projectId, projects.id))
      .innerJoin(workflowStates, eq(tickets.stateId, workflowStates.id))
      .leftJoin(assigneeUsers, eq(tickets.assigneeId, assigneeUsers.id))
      .leftJoin(creatorUsers, eq(tickets.creatorId, creatorUsers.id))
      .leftJoin(waitingOnUsers, eq(tickets.waitingOnId, waitingOnUsers.id))
      .leftJoin(projectLabels, eq(projectLabels.ticketId, tickets.id))
      .where(and(eq(tickets.projectId, projectId), activeIssue(), memberOfIssueProject(userId)))
      .orderBy(desc(tickets.createdAt), desc(tickets.ticketNumber));

    return mapIssueRowsInterned(rows);
  },
);

/** Any issue of the project (archived / deleted included). Trusts projectId. */
export async function getTicketById(
  projectId: string,
  ticketId: string,
): Promise<IssueRow | null> {
  if (!projectId || !ticketId) return null;
  const [issue] = await queryIssues(
    and(eq(tickets.projectId, projectId), eq(tickets.id, ticketId)),
    { limit: 1 },
  );
  return issue ?? null;
}

/**
 * By per-project number ("ENG-12" → 12); archived / deleted included. Trusts
 * projectId. With `viewerId`, a number that no longer exists here falls back to
 * `ticket_key_alias` (issues moved to another project keep their old key) and
 * returns the issue only if `viewerId` is a member of the project it lives in
 * now — callers compare `issue.projectId` with `projectId` and redirect.
 */
export async function getIssueByKey(
  projectId: string,
  number: number,
  viewerId?: string,
): Promise<IssueRow | null> {
  if (!projectId || !Number.isInteger(number)) return null;
  const [issue] = await queryIssues(
    and(eq(tickets.projectId, projectId), eq(tickets.ticketNumber, number)),
    { limit: 1 },
  );
  if (issue || !viewerId) return issue ?? null;

  const [moved] = await db
    .select({ ticketId: ticketKeyAliases.ticketId })
    .from(ticketKeyAliases)
    .innerJoin(projects, sql`${ticketKeyAliases.key} = ${projects.ticketKey} || '-' || ${String(number)}`)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!moved) return null;
  const [found] = await queryIssues(
    and(eq(tickets.id, moved.ticketId), memberOfIssueProject(viewerId)),
    { limit: 1 },
  );
  return found ?? null;
}

/** ("APP", 12) → "APP-12": the issue key shown to people and accepted by `parseIssueKey`. */
export function formatIssueKey(ticketKey: string, number: number): string {
  return `${ticketKey}-${number}`;
}

/** "app-12" → { prefix: 'APP', number: 12 }; null when it isn't an issue key. */
export function parseIssueKey(raw: string): { prefix: string; number: number } | null {
  const match = /^([A-Za-z0-9]+)-(\d{1,9})$/.exec(raw.trim());
  return match ? { prefix: match[1].toUpperCase(), number: Number(match[2]) } : null;
}

/**
 * "APP-12" → the issue's id + project id, following ticket_key_alias for issues
 * that moved to another project. No authorization: callers check the viewer's
 * role in the returned project (REST v1 and GraphQL both do). With
 * `memberId`, only an issue in a project that user belongs to is returned, in
 * the same two queries either way (the MCP refusal audit, which must not learn
 * or leak whether another team's key exists).
 */
export async function resolveIssueKey(
  key: string,
  opts: { memberId?: string } = {},
): Promise<{ id: string; projectId: string } | null> {
  const parsed = parseIssueKey(key);
  // REST v1 and GraphQL accept key prefixes of at most 10 characters (project keys are 2–6).
  if (!parsed || parsed.prefix.length > 10) return null;
  const member = opts.memberId ? projectMemberOf(tickets.projectId, opts.memberId) : undefined;

  const [current, alias] = await readBatch([
    db
      .select({ id: tickets.id, projectId: tickets.projectId })
      .from(tickets)
      .innerJoin(projects, eq(projects.id, tickets.projectId))
      .where(and(eq(projects.ticketKey, parsed.prefix), eq(tickets.ticketNumber, parsed.number), member))
      .limit(1),
    db
      .select({ id: tickets.id, projectId: tickets.projectId })
      .from(ticketKeyAliases)
      .innerJoin(tickets, eq(tickets.id, ticketKeyAliases.ticketId))
      .where(and(eq(ticketKeyAliases.key, `${parsed.prefix}-${parsed.number}`), member))
      .limit(1),
  ]);
  return current[0] ?? alias[0] ?? null;
}
