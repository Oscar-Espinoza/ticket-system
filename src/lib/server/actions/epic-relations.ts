// Epic dependencies ("project dependencies"): `blocks` and `related` edges
// between two epics of the same project. Write level. Stored rows are
// normalised to (blocker → blocked) or (a ~ b); "blocked by" from the UI is
// the swapped `blocks` row. One relation per pair, no self links, and no
// cycles among `blocks` edges.

import { m } from '@/lib/i18n';
import { and, eq, exists, inArray, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { db } from '@/lib/db';
import { epicRelations, epics, projects } from '@/db/schema';
import { authorizeProjectAction } from '@/lib/action-auth';
import { deleteWithEpicEvent } from '@/lib/epic-writes';
import { insertEventIf, publishIssueEvents, toStored } from '@/lib/events';
import { fail, refreshesData, type ActionResult } from '@/lib/server/action-kit';
import { isEpicRelationKind, type EpicRelationKind } from '@/lib/epic-model';

export type EpicRelationActionResult = ActionResult<{ id?: string }>;

const relatedEpics = alias(epics, 'related_epic');

export async function addEpicRelation(input: {
  projectId: string;
  epicId: string;
  otherEpicId: string;
  kind: EpicRelationKind;
}): Promise<EpicRelationActionResult> {
  const authz = await authorizeProjectAction(input?.projectId, 'write');
  if (!authz.ok) return authz;
  const { projectId, epicId, otherEpicId, kind } = input;
  if (!isEpicRelationKind(kind)) return fail(m.projects_err_invalid_relation());
  if (typeof epicId !== 'string' || typeof otherEpicId !== 'string' || !epicId || !otherEpicId) {
    return fail(m.projects_err_epic_not_found());
  }
  if (epicId === otherEpicId) return fail(m.projects_err_self_dependency());

  const found = await db.select({ id: epics.id, name: epics.name })
    .from(epics)
    .where(and(inArray(epics.id, [epicId, otherEpicId]), eq(epics.projectId, projectId)));
  const epic = found.find((e) => e.id === epicId);
  const other = found.find((e) => e.id === otherEpicId);
  if (!epic || !other) return fail(m.projects_err_epic_not_found());

  const [blocker, blocked] = kind === 'blocked_by' ? [other, epic] : [epic, other];
  const id = crypto.randomUUID();
  const [event] = toStored([{
    projectId,
    ticketId: null,
    actorId: authz.userId,
    type: 'epic.relation_added',
    data: {
      summary:
        kind === 'related'
          ? `marked epics ${epic.name} and ${other.name} as related`
          : `marked epic ${blocker.name} as blocking ${blocked.name}`,
      relationId: id,
      type: kind === 'related' ? 'related' : 'blocks',
      epicId: blocker.id,
      epicName: blocker.name,
      relatedEpicId: blocked.id,
      relatedEpicName: blocked.name,
    },
  }]);

  // Serialize additions for this project. The following statement sees all
  // committed edges after waiting for the lock, including a new indirect path.
  const pair = [epicId, otherEpicId];
  const linked = db.select({ id: epicRelations.id }).from(epicRelations).where(and(
    inArray(epicRelations.epicId, pair), inArray(epicRelations.relatedEpicId, pair),
  ));
  const noCycle = sql`not exists (
    with recursive reachable(id) as (
      select ${blocked.id}::text
      union
      select r.related_epic_id from ${epicRelations} r
      join reachable on reachable.id = r.epic_id where r.type = 'blocks'
    )
    select 1 from reachable where id = ${blocker.id}
  )`;
  const [, inserted] = await db.batch([
    db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for('no key update'),
    db.insert(epicRelations).select(
      db.select({
        id: sql<string>`${id}`.as('id'),
        epicId: sql<string>`${blocker.id}`.as('epicId'),
        relatedEpicId: sql<string>`${blocked.id}`.as('relatedEpicId'),
        type: sql<string>`${kind === 'related' ? 'related' : 'blocks'}`.as('type'),
        createdById: sql<string>`${authz.userId}`.as('createdById'),
        createdAt: sql<Date>`${event.createdAt.toISOString()}::timestamp`.as('createdAt'),
      }).from(projects).where(and(
        eq(projects.id, projectId), notExists(linked), kind === 'related' ? undefined : noCycle,
      )),
    ).returning({ id: epicRelations.id }),
    insertEventIf(event, exists(db.select({ id: epicRelations.id }).from(epicRelations).where(eq(epicRelations.id, id)))),
  ]);
  if (!inserted.length) {
    if ((await linked).length) return fail(m.projects_err_already_linked_remove());
    return fail(m.projects_err_already_blocks({ blocked: blocked.name, blocker: blocker.name }));
  }
  publishIssueEvents([event]);
  refreshesData();
  return { ok: true, id };
}

export async function removeEpicRelation(input: {
  projectId: string;
  id: string;
}): Promise<EpicRelationActionResult> {
  const authz = await authorizeProjectAction(input?.projectId, 'write');
  if (!authz.ok) return authz;
  if (typeof input.id !== 'string' || !input.id) return fail(m.projects_err_dependency_not_found());

  // Both ends must be the project's epics.
  const [relation] = await db
    .select({
      id: epicRelations.id,
      type: epicRelations.type,
      epicId: epics.id,
      epicName: epics.name,
      relatedEpicId: relatedEpics.id,
      relatedEpicName: relatedEpics.name,
    })
    .from(epicRelations)
    .innerJoin(epics, eq(epicRelations.epicId, epics.id))
    .innerJoin(relatedEpics, eq(epicRelations.relatedEpicId, relatedEpics.id))
    .where(
      and(
        eq(epicRelations.id, input.id),
        eq(epics.projectId, input.projectId),
        eq(relatedEpics.projectId, input.projectId),
      ),
    )
    .limit(1);
  if (!relation) return fail(m.projects_err_dependency_not_found());

  const deleted = await deleteWithEpicEvent(epicRelations, relation.id, {
    projectId: input.projectId,
    ticketId: null,
    actorId: authz.userId,
    type: 'epic.relation_removed',
    data: {
      summary:
        relation.type === 'blocks'
          ? `removed the dependency ${relation.epicName} → ${relation.relatedEpicName}`
          : `unlinked related epics ${relation.epicName} and ${relation.relatedEpicName}`,
      relationId: relation.id,
      type: relation.type,
      epicId: relation.epicId,
      epicName: relation.epicName,
      relatedEpicId: relation.relatedEpicId,
      relatedEpicName: relation.relatedEpicName,
    },
  });
  if (!deleted) return fail(m.projects_err_dependency_not_found());
  refreshesData();
  return { ok: true };
}
