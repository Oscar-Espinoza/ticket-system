// Everything a project's pages share (header, pickers, grouping, filters),
// loaded ONCE per request by the project layout in a single neon-http batch.
//
// Authorization is in the SQL: the project row is inner-joined on the viewer's
// membership and every other query is gated by an EXISTS on it, so a
// non-member reads nothing and gets null (the getProjectsForUser pattern).

import { cache } from '@/lib/kit/request';
import { and, eq, inArray, sql } from 'drizzle-orm';

import { db } from '@/lib/db';
import {
  cycles,
  epics,
  labels,
  milestones,
  projectMembers,
  projects,
  users,
  workflowStates,
} from '@/db/schema';
import { isEstimateScale } from '@/lib/estimates';
import type { WorkflowState } from '@/lib/issue-model';
import { sortStates } from '@/lib/workflow';
import type {
  CycleSummary,
  EpicStatus,
  EpicSummary,
  MilestoneSummary,
  ProjectData,
  ProjectLabel,
  ProjectMember,
} from '@/lib/project-data-types';

export type * from '@/lib/project-data-types';

type RawCycle = Omit<CycleSummary, 'startsAt' | 'endsAt' | 'completedAt'> & {
  startsAt: string | Date;
  endsAt: string | Date;
  completedAt: string | Date | null;
};

type RawEpic = { id: string; name: string; color: string | null; status: EpicStatus };
type RawMilestone = MilestoneSummary & { epicId: string };

export const getProjectData = cache(
  async (projectId: string, userId: string): Promise<ProjectData | null> => (await getProjectsData([projectId], userId))[0] ?? null,
);

/** The same for several projects in one query, in the order asked; those `userId` is not in are left out. */
export async function getProjectsData(projectIds: string[], userId: string): Promise<ProjectData[]> {
  if (!projectIds.some(Boolean) || !userId) return [];

  // Single membership-gated query returning project metadata and all related
  // lists via scalar JSON subqueries: non-members get 0 rows and execute none
  // of the subqueries; members get everything in one prepared round-trip.
  const rows = await db
    .select({
      id: projects.id,
      name: projects.name,
      ticketKey: projects.ticketKey,
      description: projects.description,
      role: projectMembers.role,
      estimateScale: projects.estimateScale,
      cyclesEnabled: projects.cyclesEnabled,
      triageEnabled: projects.triageEnabled,
      githubRepo: projects.githubRepo,
      workspaceId: projects.workspaceId,
      states: sql<WorkflowState[]>`coalesce((
        select json_agg(json_build_object(
          'id', ${workflowStates.id},
          'name', ${workflowStates.name},
          'type', ${workflowStates.type},
          'color', ${workflowStates.color},
          'position', ${workflowStates.position},
          'description', ${workflowStates.description}
        ))
        from ${workflowStates}
        where ${workflowStates.projectId} = ${projects.id}
      ), '[]'::json)`,
      labels: sql<ProjectLabel[]>`coalesce((
        select json_agg(json_build_object(
          'id', ${labels.id},
          'name', ${labels.name},
          'color', ${labels.color},
          'description', ${labels.description}
        ) order by ${labels.name} asc)
        from ${labels}
        where ${labels.projectId} = ${projects.id}
      ), '[]'::json)`,
      members: sql<ProjectMember[]>`coalesce((
        select json_agg(json_build_object(
          'id', ${users.id},
          'name', ${users.name},
          'image', ${users.image},
          'role', pm.role
        ) order by ${users.name} asc)
        from ${projectMembers} pm
        inner join ${users} on pm.user_id = ${users.id}
        where pm.project_id = ${projects.id}
      ), '[]'::json)`,
      cycles: sql<RawCycle[]>`coalesce((
        select json_agg(json_build_object(
          'id', ${cycles.id},
          'number', ${cycles.number},
          'name', ${cycles.name},
          'startsAt', ${cycles.startsAt},
          'endsAt', ${cycles.endsAt},
          'completedAt', ${cycles.completedAt}
        ) order by ${cycles.number} desc)
        from ${cycles}
        where ${cycles.projectId} = ${projects.id}
      ), '[]'::json)`,
      epics: sql<RawEpic[]>`coalesce((
        select json_agg(json_build_object(
          'id', ${epics.id},
          'name', ${epics.name},
          'color', ${epics.color},
          'status', ${epics.status}
        ) order by ${epics.sortOrder} asc, ${epics.name} asc)
        from ${epics}
        where ${epics.projectId} = ${projects.id} and ${epics.archivedAt} is null
      ), '[]'::json)`,
      milestones: sql<RawMilestone[]>`coalesce((
        select json_agg(json_build_object(
          'id', ${milestones.id},
          'name', ${milestones.name},
          'epicId', ${milestones.epicId}
        ) order by ${milestones.sortOrder} asc, ${milestones.name} asc)
        from ${milestones}
        inner join ${epics} on ${milestones.epicId} = ${epics.id}
        where ${epics.projectId} = ${projects.id} and ${epics.archivedAt} is null
      ), '[]'::json)`,
    })
    .from(projectMembers)
    .innerJoin(projects, eq(projectMembers.projectId, projects.id))
    .where(and(inArray(projectMembers.projectId, projectIds), eq(projectMembers.userId, userId)));

  rows.sort((a, b) => projectIds.indexOf(a.id) - projectIds.indexOf(b.id));
  return rows.flatMap((row) => {
    const memberRows = Array.isArray(row.members) ? row.members : [];
    const viewerMember = memberRows.find((m) => m.id === userId);
    if (!viewerMember) return [];

    const epicRows = Array.isArray(row.epics) ? row.epics : [];
    const milestoneRows = Array.isArray(row.milestones) ? row.milestones : [];
    const epicsById = new Map<string, EpicSummary>(
      epicRows.map((epic) => [epic.id, { ...epic, milestones: [] }]),
    );
    for (const { epicId, ...milestone } of milestoneRows) {
      epicsById.get(epicId)?.milestones.push(milestone);
    }

    const cycleRows: CycleSummary[] = (Array.isArray(row.cycles) ? row.cycles : []).map((c) => ({
      ...c,
      startsAt: c.startsAt instanceof Date ? c.startsAt : new Date(c.startsAt),
      endsAt: c.endsAt instanceof Date ? c.endsAt : new Date(c.endsAt),
      completedAt: c.completedAt ? (c.completedAt instanceof Date ? c.completedAt : new Date(c.completedAt)) : null,
    }));

    return [{
      project: {
        id: row.id,
        name: row.name,
        ticketKey: row.ticketKey,
        description: row.description,
        role: row.role,
        estimateScale: isEstimateScale(row.estimateScale) ? row.estimateScale : 'none',
        cyclesEnabled: row.cyclesEnabled,
        triageEnabled: row.triageEnabled,
        githubRepo: row.githubRepo,
        workspaceId: row.workspaceId,
      },
      states: sortStates(Array.isArray(row.states) ? row.states : []),
      labels: Array.isArray(row.labels) ? row.labels : [],
      members: memberRows,
      cycles: cycleRows,
      epics: [...epicsById.values()],
      viewer: viewerMember,
    }];
  });
}
