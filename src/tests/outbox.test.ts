// Offline outbox regressions: idempotent create replay (#4), cross-user
// session isolation (#5), and legacy queues without clientId (Sol #7).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({
  sessionUser: 'user-a' as string | null,
  created: new Map<string, { title: string; by: string }>(),
  calls: [] as { queueOwner: string; action: string; args: Record<string, unknown> }[],
  loseNextResponse: false,
}));

vi.mock('@/lib/actions/sync', () => ({
  runOutboxCall: vi.fn(async (call: { queueOwner: string; action: string; args: Record<string, unknown> }) => {
    server.calls.push(call);
    if (call.queueOwner !== server.sessionUser) return { ok: false, suspended: true, error: 'Signed in as a different account.' };
    if (call.action === 'createTicket') {
      const id = String(call.args.clientId);
      if (!server.created.has(id)) server.created.set(id, { title: String(call.args.title), by: server.sessionUser });
    }
    if (server.loseNextResponse) {
      server.loseNextResponse = false;
      throw new TypeError('Failed to fetch');
    }
    return { ok: true };
  }),
}));
vi.mock('@/lib/sync/actions', () => ({}));
vi.mock('svelte-sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock('@/lib/svelte/refresh.svelte', () => ({ refreshAfterWrite: vi.fn(async () => undefined) }));
vi.mock('@/lib/sync/broadcast', () => ({ broadcastOutboxChanged: vi.fn(), broadcastProjectChanged: vi.fn(), onOutboxChanged: vi.fn() }));

const nav = { onLine: true };
vi.stubGlobal('navigator', nav);
const outbox = await import('@/lib/svelte/outbox.svelte');

const createCall = (userId: string, title: string) => ({
  userId, projectId: 'p1', action: 'createTicket' as const,
  args: { projectId: 'p1', title }, overlay: null, label: `creating “${title}”`,
});
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };

describe('offline outbox', () => {
  beforeEach(() => {
    server.calls.length = 0;
    server.created.clear();
    server.sessionUser = 'user-a';
    nav.onLine = true;
  });

  it('reuses clientId after a lost response (#4) and backfills missing legacy keys (Sol #7)', async () => {
    server.loseNextResponse = true;
    const first = await outbox.perform(createCall('user-a', 'Lost response'));
    expect(outbox.isQueued(first)).toBe(true);
    await outbox.flush();
    await settle();
    const creates = server.calls.filter((c) => c.action === 'createTicket');
    expect(creates).toHaveLength(2);
    expect(creates[0].args.clientId).toBeTruthy();
    expect(creates[1].args.clientId).toBe(creates[0].args.clientId);
    expect(server.created.size).toBe(1);

    // Legacy item without clientId.
    server.calls.length = 0;
    server.created.clear();
    nav.onLine = false;
    await outbox.perform(createCall('user-a', 'Old build'));
    for (const item of await outbox.peekOutbox()) delete (item.args as { clientId?: string }).clientId;
    nav.onLine = true;
    server.loseNextResponse = true;
    await outbox.flush();
    await settle();
    await outbox.flush();
    await settle();
    const legacy = server.calls.filter((c) => c.action === 'createTicket');
    expect(legacy).toHaveLength(2);
    expect(legacy[0].args.clientId).toBeTruthy();
    expect(legacy[1].args.clientId).toBe(legacy[0].args.clientId);
    expect(server.created.size).toBe(1);
  });

  it('never replays one user’s queue under another user’s session (#5)', async () => {
    outbox.setSyncUser('user-a');
    nav.onLine = false;
    await outbox.perform(createCall('user-a', 'Queued by A'));
    server.sessionUser = 'user-b';
    nav.onLine = true;
    await outbox.flush();
    await settle();
    expect(server.created.size).toBe(0);
    expect(server.calls.every((c) => c.queueOwner === 'user-a')).toBe(true);

    server.sessionUser = 'user-a';
    outbox.setSyncUser('user-b');
    outbox.setSyncUser('user-a');
    await settle();
    await outbox.flush();
    await settle();
    expect([...server.created.values()]).toEqual([{ title: 'Queued by A', by: 'user-a' }]);
  });
});
