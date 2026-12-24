// A project always has exactly one owner, whatever two people click at once.
import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const caller = vi.hoisted(() => ({ id: '' }));
vi.mock('@/lib/session', async (orig) => ({ ...(await orig<typeof import('@/lib/session')>()), getSession: async () => ({ user: { id: caller.id } }) }));

import { db } from '@/lib/db';
import { projectMembers, projects, workspaceMembers, workspaces } from '@/db/schema';
import { removeMember, transferOwnership, updateMemberRole } from '@/lib/server/actions/members';
import { revokeWorkspaceMembership } from '@/lib/workspace-access';
import { localDb, makeProject, makeUser } from './fixtures';

/** Runs `first` after `second` has read the members and just before it writes. */
async function crossing(first: () => Promise<unknown>, second: () => Promise<unknown>) {
  const batch = db.batch.bind(db);
  const spy = vi.spyOn(db, 'batch').mockImplementation((async (queries: Parameters<typeof db.batch>[0]) => {
    spy.mockRestore();
    await first();
    return batch(queries);
  }) as unknown as typeof db.batch);
  await second();
}

/** Starts `work`, holds it where it first needs `projectId`, runs `meanwhile`, and lets both finish. */
async function heldAt(projectId: string, work: () => Promise<unknown>, meanwhile: () => Promise<unknown>) {
  const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await holder.connect();
  const waiting = async () => Number((await db.execute(sql`
    select count(*) as n from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0
  `)).rows[0].n);
  try {
    await holder.query('begin');
    await holder.query('select 1 from project where id = $1 for no key update', [projectId]);
    const first = work();
    await vi.waitFor(async () => expect(await waiting()).toBe(1));
    let settled = false;
    const second = meanwhile().finally(() => { settled = true; });
    await vi.waitFor(async () => expect(settled || (await waiting()) === 2).toBe(true));
    await holder.query('commit');
    await Promise.all([first, second]);
  } finally {
    await holder.end();
  }
}

describe.skipIf(!localDb)('project ownership', () => {
  let owner: string, admin: string, ana: string, ben: string, project: string;
  const as = (id: string) => { caller.id = id; };
  const rowOf = async (userId: string) => (await db.select().from(projectMembers).where(and(eq(projectMembers.projectId, project), eq(projectMembers.userId, userId))))[0];
  const owners = async () => {
    const rows = await db.select({ id: projectMembers.userId }).from(projectMembers).where(and(eq(projectMembers.projectId, project), eq(projectMembers.role, 'owner')));
    const [{ ownerId }] = await db.select({ ownerId: projects.ownerId }).from(projects).where(eq(projects.id, project));
    expect(rows.map((r) => r.id)).toEqual([ownerId]);
    return ownerId;
  };
  const transferTo = async (userId: string) => transferOwnership({ projectId: project, memberId: (await rowOf(userId)).id });
  const remove = async (userId: string) => {
    const form = new FormData();
    form.set('projectId', project);
    form.set('memberId', (await rowOf(userId)).id);
    return removeMember({}, form);
  };

  beforeEach(async () => {
    [owner, admin, ana, ben] = await Promise.all(['owner', 'admin', 'ana', 'ben'].map(makeUser));
    project = await makeProject(owner, 'OWN', [admin, ana, ben]);
    await db.update(projectMembers).set({ role: 'admin' }).where(eq(projectMembers.id, (await rowOf(admin)).id));
    as(owner);
  });

  it('moves to the new owner, and the old one stays as admin', async () => {
    expect(await transferTo(ana)).toEqual({ ok: true });
    expect(await owners()).toBe(ana);
    expect((await rowOf(owner)).role).toBe('admin');
  });

  it('keeps one owner when two transfers cross', async () => {
    await crossing(() => transferTo(ana), () => transferTo(ben));
    expect(await owners()).toBe(ana);
  });

  it('keeps the new owner when an admin removes or demotes them at the same moment', async () => {
    as(admin);
    await crossing(async () => { as(owner); await transferTo(ana); }, () => remove(ana));
    expect(await owners()).toBe(ana);

    as(owner);
    await crossing(async () => { as(ana); await transferTo(ben); }, async () => updateMemberRole({ projectId: project, memberId: (await rowOf(ben)).id, role: 'guest' }));
    expect(await owners()).toBe(ben);
  });

  it('keeps the old owner when the chosen person was just removed', async () => {
    await crossing(async () => { as(admin); await remove(ana); }, () => transferTo(ana));
    expect(await owners()).toBe(owner);
  });

  /** A workspace of `boss` with `project` in it; `owner` and `ana` are members. */
  async function makeWorkspace() {
    const boss = await makeUser('boss');
    const now = new Date();
    const workspace = crypto.randomUUID();
    await db.insert(workspaces).values({ id: workspace, name: 'W', slug: workspace, ownerId: boss, createdAt: now, updatedAt: now });
    const join = (userId: string, role: 'owner' | 'member') => ({ id: crypto.randomUUID(), workspaceId: workspace, userId, role, createdAt: now });
    await db.insert(workspaceMembers).values([join(boss, 'owner'), join(owner, 'member'), join(ana, 'member')]);
    await moveTo(workspace, project);
    return { boss, workspace };
  }
  const moveTo = (workspaceId: string | null, id: string) => db.update(projects).set({ workspaceId }).where(eq(projects.id, id));

  it('leaves every project with one owner when projects join, leave or change hands while someone is removed from the workspace', async () => {
    const { boss, workspace } = await makeWorkspace();
    const first = project;
    const second = await makeProject(owner, 'SEC', [ben]);
    const revoke = () => revokeWorkspaceMembership(workspace, owner);
    const rejoin = async () => {
      await db.insert(workspaceMembers).values({ id: crypto.randomUUID(), workspaceId: workspace, userId: owner, role: 'member', createdAt: new Date() });
      project = first;
      as(boss);
      await transferTo(ana);
      as(ana);
      await db.insert(projectMembers).values({ id: crypto.randomUUID(), projectId: first, userId: owner, role: 'member', createdAt: new Date() });
      await transferTo(owner);
    };
    const bothOwned = async () => {
      const found = [];
      for (project of [first, second]) found.push(await owners());
      return found;
    };

    // It joins too late to be part of the removal, so it stays with its owner.
    await heldAt(first, revoke, () => moveTo(workspace, second));
    expect(await bothOwned()).toEqual([boss, owner]);

    // It tries to leave in the middle.
    await rejoin();
    await heldAt(first, revoke, () => moveTo(null, second));
    const [, afterLeaving] = await bothOwned();
    expect([boss, owner]).toContain(afterLeaving);

    // It changes hands in the middle: either order is fine, but nobody gets an error.
    await rejoin();
    const third = await makeProject(owner, 'THI', [ben]);
    await moveTo(workspace, third);
    await heldAt(first, revoke, async () => { project = third; as(owner); await transferTo(ben); });
    project = third;
    expect([boss, ben]).toContain(await owners());
    project = first;
    expect(await owners()).toBe(boss);
  });

  it('leaves every project with one owner when someone leaves the workspace during a transfer', async () => {
    const { boss, workspace } = await makeWorkspace();

    // Ana leaves just as the project becomes hers: it goes to the workspace owner.
    await crossing(() => transferTo(ana), () => revokeWorkspaceMembership(workspace, ana));
    expect(await owners()).toBe(boss);
    expect(await rowOf(ana)).toBeUndefined();

    // The owner leaves just after giving it to Ben: it stays Ben's.
    as(boss);
    await transferTo(owner);
    await crossing(async () => { as(owner); await transferTo(ben); }, () => revokeWorkspaceMembership(workspace, owner));
    expect(await owners()).toBe(ben);
    expect(await rowOf(owner)).toBeUndefined();
  });
});
