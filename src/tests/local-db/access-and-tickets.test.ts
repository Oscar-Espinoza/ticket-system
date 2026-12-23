// Consolidated access control, project/membership actions, ticket isolation &
// concurrency, and waiting-on/follow-up member-isolation integration tests.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';

const session = vi.hoisted(() => ({ userId: '' }));

vi.mock('@/lib/kit/request', async (orig) => ({
  ...(await orig<typeof import('@/lib/kit/request')>()),
  after: () => undefined,
  headers: async () => new Headers(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => (session.userId ? { user: { id: session.userId } } : null)),
    },
  },
}));

import { localDb } from './guard';
import { db } from '@/lib/db';
import { apiKeys, invitations, notifications, projectMembers, projects, tickets, users, workflowStates, workspaceMembers, workspaces } from '@/db/schema';
import { generateApiKey } from '@/lib/api-auth';
import { getMemberProject, ProjectAccessError, requireProjectMember, requireProjectOwner } from '@/lib/project-access';
import { getProjectsForUser } from '@/lib/components/project-list.server';
import { createProject } from '@/lib/server/actions/projects';
import { generateInviteLink } from '@/lib/server/actions/invite';
import { joinProject } from '@/lib/server/actions/join';
import { removeMember } from '@/lib/server/actions/members';
import { createTicket, deleteTicket, restoreIssue, updateIssue } from '@/lib/server/actions/tickets';
import { leaveWorkspace, removeWorkspaceMember } from '@/lib/server/actions/workspaces';
import { handleMcpPost } from '@/lib/server/mcp/http';
import { GET as restListProjects } from '@/routes/api/v1/projects/+server';
import { GET as restListProjectIssues } from '@/routes/api/v1/projects/[id]/issues/+server';
import { GET as restGetIssue } from '@/routes/api/v1/issues/[key]/+server';
import { getProjectIssues } from '@/lib/tickets';
import { getProjectData } from '@/lib/project-data';
import * as issues from '@/lib/issue-service';
import { run as runFollowUps } from '@/lib/cron/jobs/follow-ups';
import { toDateString } from '@/lib/dates';
import { workflowStateInserts } from '@/lib/workflow-server';

const RUN = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
let seq = 0;
const userIds: string[] = [];
const projectIds: string[] = [];
const workspaceIds: string[] = [];

const uniqueKey = () =>
  `T${Math.random().toString(36).replace(/[^a-z]/g, '').toUpperCase().padEnd(5, 'Q').slice(0, 5)}`;

async function insertUser(tag: string) {
  const id = `test-at-${tag}-${RUN}-${++seq}`;
  const now = new Date();
  await db.insert(users).values({ id, name: `Test ${tag}`, email: `${id}@example.test`, emailVerified: false, createdAt: now, updatedAt: now });
  userIds.push(id);
  return id;
}

async function insertProject(ownerId: string, memberIds: string[] = []) {
  const id = `test-at-proj-${RUN}-${++seq}`;
  const ticketKey = uniqueKey();
  const now = new Date();
  await db.insert(projects).values({ id, name: `Proj ${ticketKey}`, ticketKey, ticketCounter: 0, ownerId, createdAt: now, updatedAt: now });
  projectIds.push(id);
  const stateRows = workflowStateInserts(id, now);
  await db.insert(workflowStates).values(stateRows);
  await db.insert(projectMembers).values(
    [{ userId: ownerId, role: 'owner' as const }, ...memberIds.map((userId) => ({ userId, role: 'member' as const }))].map((m) => ({
      id: `${id}-${m.userId}`,
      projectId: id,
      userId: m.userId,
      role: m.role,
      createdAt: now,
    })),
  );
  return { id, ticketKey, states: Object.fromEntries(stateRows.map((s) => [s.name, s.id!])) };
}

let owner: string;
let member: string;
let outsider: string;
let project: Awaited<ReturnType<typeof insertProject>>;
let otherProject: Awaited<ReturnType<typeof insertProject>>;

beforeAll(async () => {
  if (!localDb) return;
  [owner, member, outsider] = await Promise.all([insertUser('owner'), insertUser('member'), insertUser('outsider')]);
  [project, otherProject] = await Promise.all([insertProject(owner, [member]), insertProject(outsider)]);
});

afterAll(async () => {
  if (projectIds.length) await db.delete(projects).where(inArray(projects.id, projectIds));
  if (workspaceIds.length) await db.delete(workspaces).where(inArray(workspaces.id, workspaceIds));
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

beforeEach(() => {
  session.userId = owner;
});

describe.skipIf(!localDb)('project & role access control', () => {
  it('enforces requireProjectMember, requireProjectOwner, getMemberProject, and getProjectsForUser', async () => {
    expect((await requireProjectMember(project.id, owner)).role).toBe('owner');
    expect((await requireProjectMember(project.id, member)).role).toBe('member');
    await expect(requireProjectMember(project.id, outsider)).rejects.toBeInstanceOf(ProjectAccessError);

    expect((await requireProjectOwner(project.id, owner)).role).toBe('owner');
    await expect(requireProjectOwner(project.id, member)).rejects.toBeInstanceOf(ProjectAccessError);
    await expect(requireProjectOwner(project.id, outsider)).rejects.toBeInstanceOf(ProjectAccessError);

    expect(await getMemberProject(project.id, member)).toMatchObject({ id: project.id, role: 'member' });
    expect(await getMemberProject(project.id, outsider)).toBeNull();
    expect(await getMemberProject('', owner)).toBeNull();

    const memberProjects = (await getProjectsForUser(member)).map((p) => p.id);
    expect(memberProjects).toContain(project.id);
    expect(memberProjects).not.toContain(otherProject.id);
  });

  it('createProject creates project+owner atomically and rejects duplicate or invalid keys', async () => {
    const key = uniqueKey();
    const form = (name: string, ticketKey: string) => {
      const fd = new FormData();
      fd.set('name', name);
      fd.set('ticketKey', ticketKey);
      return fd;
    };
    expect(await createProject({}, form('Alpha', key))).toMatchObject({ success: true });
    const [created] = await db.select().from(projects).where(eq(projects.ticketKey, key));
    projectIds.push(created.id);
    const [ownerRow] = await db.select().from(projectMembers).where(eq(projectMembers.projectId, created.id));
    expect(ownerRow).toMatchObject({ userId: owner, role: 'owner' });

    const dupe = await createProject({}, form('Dupe', key));
    expect(dupe.errors?.ticketKey).toBeTruthy();
    expect(dupe.success).not.toBe(true);

    for (const bad of ['a', '1', 'TOOLONGKEY']) {
      const res = await createProject({}, form('Bad', bad));
      expect(res.errors?.ticketKey).toBeTruthy();
      expect(await db.select({ id: projects.id }).from(projects).where(eq(projects.ticketKey, bad))).toEqual([]);
    }
  });
});

describe.skipIf(!localDb)('membership invitations & removal', () => {
  it('generateInviteLink is owner-only and replaces the active token', async () => {
    const p = await insertProject(owner, [member]);
    const fd = new FormData();
    fd.set('projectId', p.id);

    session.userId = member;
    expect((await generateInviteLink({}, fd)).errors?.server).toBeTruthy();

    session.userId = owner;
    expect((await generateInviteLink({}, fd)).success).toBe(true);
    const [first] = await db.select().from(invitations).where(eq(invitations.projectId, p.id));
    expect(first.token.length).toBeGreaterThan(0);
    expect(Math.abs(first.expiresAt.getTime() - (Date.now() + 30 * 86_400_000))).toBeLessThan(5 * 60_000);

    await generateInviteLink({}, fd);
    const secondRows = await db.select().from(invitations).where(eq(invitations.projectId, p.id));
    expect(secondRows).toHaveLength(1);
    expect(secondRows[0].token).not.toBe(first.token);
  });

  it('joinProject is idempotent and rejects expired or unknown tokens identically', async () => {
    const p = await insertProject(owner);
    const joiner = await insertUser('joiner');
    const validTok = `tok-valid-${RUN}`;
    const expiredTok = `tok-exp-${RUN}`;
    await db.insert(invitations).values([
      { id: `inv-v-${RUN}`, projectId: p.id, token: validTok, expiresAt: new Date(Date.now() + 86_400_000), createdAt: new Date() },
      { id: `inv-e-${RUN}`, projectId: p.id, token: expiredTok, expiresAt: new Date(Date.now() - 1000), createdAt: new Date() },
    ]);

    const join = (tok: string) => {
      const fd = new FormData();
      fd.set('token', tok);
      return joinProject({}, fd);
    };
    session.userId = joiner;
    expect(await join(expiredTok)).toEqual({ error: 'invalid' });
    expect(await join(`garbage-${RUN}`)).toEqual({ error: 'invalid' });
    expect(await db.select().from(projectMembers).where(eq(projectMembers.userId, joiner))).toEqual([]);

    await expect(join(validTok)).rejects.toThrow(`NEXT_REDIRECT:/dashboard/projects/${p.id}`);
    await expect(join(validTok)).rejects.toThrow(`NEXT_REDIRECT:/dashboard/projects/${p.id}`);
    const rows = await db.select().from(projectMembers).where(eq(projectMembers.userId, joiner));
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe('member');
  });

  it('removeMember deletes a member, refuses removing an owner, and refuses self-remove', async () => {
    const target = await insertUser('rm-target');
    const secondOwner = await insertUser('rm-owner2');
    const p = await insertProject(secondOwner, [target]);
    await db.insert(projectMembers).values({ id: `rm-own-${RUN}`, projectId: p.id, userId: owner, role: 'owner', createdAt: new Date() });

    const rm = (memberId: string) => {
      const fd = new FormData();
      fd.set('projectId', p.id);
      fd.set('memberId', memberId);
      return removeMember({}, fd);
    };
    expect((await rm(`${p.id}-${secondOwner}`)).errors?.server).toBeTruthy();
    expect((await rm(`rm-own-${RUN}`)).errors?.server).toBeTruthy();
    expect((await rm(`${p.id}-${target}`)).success).toBe(true);
    expect(await db.select().from(projectMembers).where(eq(projectMembers.id, `${p.id}-${target}`))).toEqual([]);
  });
});

describe.skipIf(!localDb)('tickets isolation, concurrency, trash/restore & auth', () => {
  it('assigns unique numbers under concurrent creation and rejects invalid input or foreign state', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => createTicket({ projectId: project.id, title: `C${i}` })));
    const nums = results.map((r) => (r.ok ? r.ticket!.number : -1));
    expect(nums).not.toContain(-1);
    expect(new Set(nums).size).toBe(10);

    expect(await createTicket({ projectId: project.id, title: '   ' })).toMatchObject({ ok: false, field: 'title' });
    expect(await createTicket({ projectId: project.id, title: 'x'.repeat(201) })).toMatchObject({ ok: false, field: 'title' });
    expect(await createTicket({ projectId: project.id, title: 'Bad state', stateId: otherProject.states.Todo })).toMatchObject({ ok: false, field: 'stateId' });
  });

  it('enforces cross-project isolation, non-member assignee refusal, trash/restore, and action authorization', async () => {
    const created = await createTicket({ projectId: project.id, title: 'Owned' });
    if (!created.ok || !created.ticket) throw new Error('setup');
    const t = created.ticket;

    // Cross-project ticket isolation + foreign state + outsider assignee.
    session.userId = outsider;
    const foreign = await createTicket({ projectId: otherProject.id, title: 'Foreign' });
    if (!foreign.ok || !foreign.ticket) throw new Error('setup');
    session.userId = owner;
    expect(await updateIssue({ projectId: project.id, id: foreign.ticket.id, patch: { title: 'Hijack' } })).toMatchObject({ ok: false });
    expect(await deleteTicket({ projectId: project.id, id: foreign.ticket.id })).toMatchObject({ ok: false });
    expect((await db.select().from(tickets).where(eq(tickets.id, foreign.ticket.id)))[0]).toMatchObject({ title: 'Foreign', deletedAt: null });

    expect(await updateIssue({ projectId: project.id, id: t.id, patch: { stateId: otherProject.states.Done } })).toMatchObject({ ok: false });
    expect(await updateIssue({ projectId: project.id, id: t.id, patch: { assigneeId: outsider } })).toMatchObject({ ok: false });

    // Trash & restore (data loss guard).
    expect(await deleteTicket({ projectId: project.id, id: t.id })).toMatchObject({ ok: true });
    expect((await getProjectIssues(project.id, owner)).map((i) => i.id)).not.toContain(t.id);
    expect(await restoreIssue({ projectId: project.id, id: t.id })).toMatchObject({ ok: true });
    expect((await getProjectIssues(project.id, owner)).map((i) => i.id)).toContain(t.id);

    // Non-member & unauthenticated authorization across reads and writes.
    expect(await getProjectData(project.id, outsider)).toBeNull();
    expect(await getProjectIssues(project.id, outsider)).toEqual([]);
    session.userId = outsider;
    for (const res of [
      await createTicket({ projectId: project.id, title: 'x' }),
      await updateIssue({ projectId: project.id, id: t.id, patch: { title: 'x' } }),
      await deleteTicket({ projectId: project.id, id: t.id }),
    ]) {
      expect(res).toEqual({ ok: false, error: 'Forbidden' });
    }
    session.userId = '';
    expect(await createTicket({ projectId: project.id, title: 'x' })).toEqual({ ok: false, error: 'Not authenticated' });
    session.userId = member;
    expect((await createTicket({ projectId: project.id, title: 'By member' })).ok).toBe(true);
  });

  it('enforces waiting-on project membership on create, update, move, and follow-up notifications after removal', async () => {
    const left = await insertUser('left-member');
    const src = await insertProject(owner, [member, left]);
    const dst = await insertProject(owner, [member]);

    expect(await issues.createIssue({ userId: owner }, src.id, { title: 'Out', waitingOnId: outsider })).toMatchObject({ ok: false, field: 'waitingOnId' });
    const kept = await issues.createIssue({ userId: owner }, src.id, { title: 'Kept', waitingOnId: member });
    const dropped = await issues.createIssue({ userId: owner }, src.id, { title: 'Dropped', waitingOnId: left });
    if (!kept.ok || !dropped.ok) throw new Error('setup');
    expect((await issues.updateIssueFields({ userId: owner }, src.id, kept.issue.id, { waitingOnId: outsider })).ok).toBe(false);

    const movedKept = await issues.moveIssue({ userId: owner }, src.id, kept.issue.id, dst.id);
    const movedDropped = await issues.moveIssue({ userId: owner }, src.id, dropped.issue.id, dst.id);
    expect(movedKept.ok && movedKept.issue.waitingOn?.id).toBe(member);
    expect(movedDropped.ok && movedDropped.issue.waitingOn).toBeNull();

    // Removed assignee gets no follow-up notification; re-assigning to a current member notifies them.
    const now = new Date(2026, 10, 12, 9, 0, 0);
    const fu = await issues.createIssue({ userId: owner }, src.id, { title: 'FU', assigneeId: left, followUp: toDateString(now) });
    if (!fu.ok) throw new Error('setup');
    await db.delete(projectMembers).where(and(eq(projectMembers.projectId, src.id), eq(projectMembers.userId, left)));
    await runFollowUps(now);
    const notes = () => db.select({ userId: notifications.userId }).from(notifications).where(and(eq(notifications.ticketId, fu.issue.id), eq(notifications.type, 'follow_up')));
    expect(await notes()).toEqual([]);
    await issues.updateIssueFields({ userId: owner }, src.id, fu.issue.id, { assigneeId: member });
    await runFollowUps(now);
    expect((await notes()).map((n) => n.userId)).toEqual([member]);
  });
});

describe.skipIf(!localDb)('workspace removal & leave project-access revocation', () => {
  const ORIGIN = process.env.PUBLIC_APP_URL || process.env.BETTER_AUTH_URL || 'http://localhost:3000';
  let rpcId = 0;

  async function makeApiKey(userId: string) {
    const { key, prefix, hash } = generateApiKey();
    await db.insert(apiKeys).values({ id: crypto.randomUUID(), userId, name: 'ws-revocation', prefix, keyHash: hash, createdAt: new Date() });
    return key;
  }

  async function mcpCall(token: string, name: string, args: Record<string, unknown> = {}) {
    const res = await handleMcpPost(
      new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-06-18',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }),
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { isError?: boolean; content: { type: string; text: string }[] } };
    return body.result;
  }
  const mcpText = (r: { content: { type: string; text: string }[] }) => r.content.map((c) => c.text).join('\n');

  const bearerReq = (path: string, token: string) =>
    new Request(`${ORIGIN}${path}`, { headers: { authorization: `Bearer ${token}` } });

  it('ends MCP, REST, and web access to workspace projects on remove and leave while preserving direct project guests', async () => {
    const [removed, leaver, directGuest] = await Promise.all([
      insertUser('ws-removed'),
      insertUser('ws-leaver'),
      insertUser('ws-direct-guest'),
    ]);
    const now = new Date();
    const wsId = `test-ws-${RUN}-${++seq}`;
    workspaceIds.push(wsId);
    await db.insert(workspaces).values({
      id: wsId,
      name: 'Revocation WS',
      slug: `rev-ws-${RUN}-${seq}`,
      ownerId: owner,
      aiConnectorsAllowed: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(workspaceMembers).values([
      { id: `${wsId}-own`, workspaceId: wsId, userId: owner, role: 'owner', createdAt: now },
      { id: `${wsId}-rem`, workspaceId: wsId, userId: removed, role: 'member', createdAt: now },
      { id: `${wsId}-lv`, workspaceId: wsId, userId: leaver, role: 'member', createdAt: now },
    ]);

    // wsProj: workspace project with removed, leaver, and a direct project-only guest (not in workspace_member).
    // ownedWsProj: workspace project owned by `removed` (simulates createWorkspaceProject).
    // standalone: unrelated project outside the workspace that `removed` must keep.
    const [wsProj, ownedWsProj, standalone] = await Promise.all([
      insertProject(owner, [removed, leaver]),
      insertProject(removed, []),
      insertProject(removed, []),
    ]);
    await db.update(projects).set({ workspaceId: wsId }).where(inArray(projects.id, [wsProj.id, ownedWsProj.id]));
    await db.insert(projectMembers).values({
      id: `${wsProj.id}-${directGuest}`,
      projectId: wsProj.id,
      userId: directGuest,
      role: 'guest',
      createdAt: now,
    });

    const token = `wsrevtoken${RUN.replace(/[^a-z0-9]/gi, '')}`;
    const [wsIssue, ownedIssue, standaloneIssue] = await Promise.all([
      issues.createIssue({ userId: owner }, wsProj.id, { title: `Secret ${token} team issue` }),
      issues.createIssue({ userId: removed }, ownedWsProj.id, { title: `Secret ${token} owned issue` }),
      issues.createIssue({ userId: removed }, standalone.id, { title: 'Personal standalone issue' }),
    ]);
    if (!wsIssue.ok || !ownedIssue.ok || !standaloneIssue.ok) throw new Error('setup');

    const [removedKey, leaverKey, guestKey] = await Promise.all([
      makeApiKey(removed),
      makeApiKey(leaver),
      makeApiKey(directGuest),
    ]);

    // Sanity check: before removal, `removed` can read workspace projects via REST and MCP.
    expect((await restGetIssue({ request: bearerReq(`/api/v1/issues/${wsIssue.issue.key}`, removedKey), params: { key: wsIssue.issue.key } })).status).toBe(200);
    expect((await mcpCall(removedKey, 'get_issue', { key: wsIssue.issue.key })).isError).toBeUndefined();
    expect((await mcpCall(removedKey, 'get_issue', { key: ownedIssue.issue.key })).isError).toBeUndefined();

    // 1) Workspace owner removes `removed` -> loses access to BOTH workspace projects across REST, MCP, and web app.
    session.userId = owner;
    expect(await removeWorkspaceMember({ workspaceId: wsId, userId: removed })).toEqual({ ok: true });

    const remProjectsRes = await restListProjects({ request: bearerReq('/api/v1/projects', removedKey), params: {} });
    const remProjectIds = ((await remProjectsRes.json()) as { projects: { id: string }[] }).projects.map((p) => p.id);
    expect(remProjectIds).not.toContain(wsProj.id);
    expect(remProjectIds).not.toContain(ownedWsProj.id);
    expect(remProjectIds).toContain(standalone.id);

    for (const pid of [wsProj.id, ownedWsProj.id]) {
      expect((await restListProjectIssues({ request: bearerReq(`/api/v1/projects/${pid}/issues`, removedKey), params: { id: pid } })).status).toBe(404);
      expect(await getMemberProject(pid, removed)).toBeNull();
      expect(await getProjectData(pid, removed)).toBeNull();
    }
    for (const key of [wsIssue.issue.key, ownedIssue.issue.key]) {
      expect((await restGetIssue({ request: bearerReq(`/api/v1/issues/${key}`, removedKey), params: { key } })).status).toBe(404);
      expect((await mcpCall(removedKey, 'get_issue', { key })).isError).toBe(true);
    }
    const remMcpProjects = mcpText(await mcpCall(removedKey, 'list_projects'));
    expect(remMcpProjects).not.toContain(wsProj.ticketKey);
    expect(remMcpProjects).not.toContain(ownedWsProj.ticketKey);
    expect(remMcpProjects).toContain(standalone.ticketKey);
    const remMcpSearch = mcpText(await mcpCall(removedKey, 'search_issues', { query: token }));
    expect(remMcpSearch).toContain('no issues');
    expect(remMcpSearch).not.toContain(wsIssue.issue.key);
    expect(remMcpSearch).not.toContain(ownedIssue.issue.key);

    // Ownership of `ownedWsProj` transferred to workspace owner so no project is ownerless.
    const [transferred] = await db.select({ ownerId: projects.ownerId }).from(projects).where(eq(projects.id, ownedWsProj.id));
    expect(transferred.ownerId).toBe(owner);
    expect((await requireProjectMember(ownedWsProj.id, owner)).role).toBe('owner');

    // 2) `leaver` leaves the workspace -> loses access across REST, MCP, and web app.
    session.userId = leaver;
    await expect(leaveWorkspace({ workspaceId: wsId })).rejects.toThrow('NEXT_REDIRECT:/dashboard');

    const lvProjectsRes = await restListProjects({ request: bearerReq('/api/v1/projects', leaverKey), params: {} });
    expect(((await lvProjectsRes.json()) as { projects: { id: string }[] }).projects).toEqual([]);
    expect((await restListProjectIssues({ request: bearerReq(`/api/v1/projects/${wsProj.id}/issues`, leaverKey), params: { id: wsProj.id } })).status).toBe(404);
    expect((await restGetIssue({ request: bearerReq(`/api/v1/issues/${wsIssue.issue.key}`, leaverKey), params: { key: wsIssue.issue.key } })).status).toBe(404);
    expect(mcpText(await mcpCall(leaverKey, 'list_projects'))).not.toContain(wsProj.ticketKey);
    expect((await mcpCall(leaverKey, 'get_issue', { key: wsIssue.issue.key })).isError).toBe(true);
    expect(await getMemberProject(wsProj.id, leaver)).toBeNull();

    // 3) Direct project-only guest (not in workspace_member) keeps read access via REST and MCP.
    expect((await restGetIssue({ request: bearerReq(`/api/v1/issues/${wsIssue.issue.key}`, guestKey), params: { key: wsIssue.issue.key } })).status).toBe(200);
    expect((await mcpCall(guestKey, 'get_issue', { key: wsIssue.issue.key })).isError).toBeUndefined();
  });
});
