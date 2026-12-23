// A project always has exactly one owner, whatever two people click at once.
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const caller = vi.hoisted(() => ({ id: '' }));
vi.mock('@/lib/session', async (orig) => ({ ...(await orig<typeof import('@/lib/session')>()), getSession: async () => ({ user: { id: caller.id } }) }));

import { db } from '@/lib/db';
import { projectMembers, projects } from '@/db/schema';
import { removeMember, transferOwnership, updateMemberRole } from '@/lib/server/actions/members';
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
});
