import { describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { workspaceMembers, workspaces } from '@/db/schema';
import { db } from '@/lib/db';
import { defaults } from '@/lib/branding';
import { saveBranding } from '@/lib/server/actions/workspaces';
import { loadAppShellData } from '@/lib/components/app-shell/app-shell.server';
import { localDb, makeUser } from './fixtures';

let viewer: string;
vi.mock('@/lib/session', async orig => ({
  ...(await orig<typeof import('@/lib/session')>()),
  sessionUserId: () => viewer,
}));

describe.skipIf(!localDb)('workspace branding writes', () => {
  it('persists, isolates and resets branding and rejects unauthorized or invalid changes', async () => {
    const owner = await makeUser(), member = await makeUser(), admin = await makeUser(), outsider = await makeUser();
    const id = crypto.randomUUID(), now = new Date();
    await db.insert(workspaces).values({ id, name: 'Test', slug: id.slice(0, 8), ownerId: owner, createdAt: now, updatedAt: now });
    await db.insert(workspaceMembers).values([owner, member, admin].map((userId, i) => ({
      id: crypto.randomUUID(), userId, workspaceId: id, role: (['owner', 'member', 'admin'] as const)[i], createdAt: now,
    })));
    const input = { workspaceId: id, branding: { ...defaults, brand: '#abcdef' } };
    try {
      for (viewer of [member, outsider]) expect((await saveBranding(input)).ok).toBe(false);
      viewer = admin;
      expect((await saveBranding({ ...input, branding: { ...defaults, brand: '#xyz' } })).ok).toBe(false);
      expect((await saveBranding(input)).ok).toBe(true);
      expect((await loadAppShellData(member)).workspaces[0].branding).toEqual(input.branding);
      expect((await loadAppShellData(outsider)).workspaces).toEqual([]);
      viewer = owner;
      expect((await saveBranding({ workspaceId: id, branding: null })).ok).toBe(true);
      expect((await loadAppShellData(member)).workspaces[0].branding).toBeNull();
    } finally {
      await db.delete(workspaces).where(eq(workspaces.id, id));
    }
  });
});
