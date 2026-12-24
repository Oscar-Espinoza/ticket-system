// Nobody reads or changes a workspace they are not in, and a guest only reads
// and comments. Every server action, page load and session API route is found
// on disk and called with real ids of someone else's data, so a new one is
// covered the day it is written.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { db } from '@/lib/db';
import { users } from '@/db/schema';
import { localDb } from './guard';
import { dropWorlds, hiddenIn, makeWorld, snapshot, type World } from './foreign-world';

const caller = vi.hoisted(() => ({ id: '', apiKey: '' }));

vi.mock('$app/server', async (orig) => ({
  ...(await orig<typeof import('$app/server')>()),
  getRequestEvent: () => eventFor({}),
}));

type Fn = (...args: unknown[]) => unknown;
type Module = Record<string, Fn>;
type Load = { load?: Fn };
// Webhooks, cron and Slack carry their own signature and have their own tests.
const files = {
  actions: import.meta.glob<Module>('/src/lib/server/actions/*.ts'),
  loads: import.meta.glob<Load>('/src/routes/**/+{page,layout}.server.ts'),
  routes: import.meta.glob<Module>(['/src/routes/api/**/+server.ts', '!**/webhooks/**', '!**/cron/**', '!**/slack/**']),
};
const importAll = async <T>(glob: Record<string, () => Promise<T>>) =>
  Object.fromEntries(await Promise.all(Object.entries(glob).map(async ([file, load]) => [file, await load()] as const)));
let actions: Record<string, Module>;
let loads: Record<string, Load>;
let routes: Record<string, Module>;

const RUN = Math.random().toString(36).slice(2, 8);
const VICTIM = `vic${RUN}`;
const STRANGER = `str${RUN}`;
const SECRET = `SECRET${RUN}`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
let victim: World;
let stranger: World;

function eventFor(params: Record<string, string>, init: RequestInit = {}, path = '/x'): RequestEvent {
  const url = new URL(path, 'http://localhost:3000');
  if (caller.apiKey) init = { ...init, headers: { ...init.headers, authorization: `Bearer ${caller.apiKey}` } };
  const user = caller.id
    ? { id: caller.id, name: caller.id, email: `${caller.id}@test.local`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() }
    : null;
  return {
    params, url, request: new Request(url, init), route: { id: null }, isDataRequest: true, isRemoteRequest: false,
    locals: { user, session: user && { id: `${caller.id}-s`, userId: caller.id, createdAt: new Date(0), expiresAt: new Date(4e12) } },
    cookies: { get: () => undefined, getAll: () => [], set: () => {}, delete: () => {}, serialize: () => '' },
    getClientAddress: () => '127.0.0.1', setHeaders: () => {}, depends: () => {}, untrack: (f: Fn) => f(), fetch,
  } as unknown as RequestEvent;
}

/** One input with every field name the actions read. `home` is the project it claims, `w` owns everything else. */
function inputFor(home: World, w: World, id: string, ticketId: string): Record<string, unknown> {
  const fields = {
    title: 'Typed', name: 'Typed', description: 'Typed', body: 'Typed', content: 'Typed', markdown: 'Typed', color: '#112233',
    priority: 'high', status: 'planned', health: 'at_risk', startDate: '2030-01-01', endDate: '2030-01-07', targetDate: '2030-02-01', dueDate: '2030-01-05',
    stateId: w.states[2], assigneeId: w.users.owner, waitingOnId: w.users.owner, leadId: w.users.owner, ownerId: w.users.owner,
    parentId: w.ticket2, cycleId: w.cycle, epicId: w.epic, milestoneId: w.milestone, labelIds: [w.label], customerId: w.customer,
  };
  return {
    projectId: home.project, workspaceId: home.workspace, id, ids: [id], ticketId, issueId: ticketId,
    ...fields, commentId: w.comment, attachmentId: w.attachment, otherEpicId: w.epic2, initiativeId: w.initiative, memberId: w.members.member,
    invitationId: w.invitation, webhookId: w.webhook, deliveryId: w.delivery, replacementId: w.states[0], relatedTicketId: w.ticket2,
    originalId: w.ticket2, relationId: w.relation, userId: w.users.member, teamId: w.team, sessionId: w.session, clientId: undefined,
    toProjectId: w.project, templateId: w.projectTemplate, targetType: 'issue', targetId: ticketId, prOpenStateId: w.states[0], prMergeStateId: w.states[2],
    patch: fields, kind: 'blocks', emoji: '👍', role: 'guest', email: 'new-person@test.local', url: 'https://example.com/hook', events: ['issue.created'],
    enabled: true, allowed: true, subscribed: true, rollover: true, shared: true, read: true, archived: true, query: SECRET, previous: null, next: `@[x](${w.users.owner})`,
    remindAt: '2099-01-01T00:00:00Z', until: '2099-01-01T00:00:00Z', type: 'started', direction: 'down', importance: 'high', repo: 'o/r', token: 'token',
    provider: 'gitlab', filters: {}, display: {}, data: {}, widgets: [{ id: 'w1', type: 'issues_by_status', config: { projectId: w.project } }],
    schedule: { freq: 'daily', interval: 1, start: '2030-01-01' }, records: [{ title: 'Imported' }], policy: { urgent: 4 }, cyclesEnabled: true,
    durationWeeks: 2, startWeekday: 1, cooldownWeeks: 0, autoCreate: false, autoRollover: false, triageEnabled: true, autoArchiveMonths: null,
    autoCloseMonths: null, confirm: home.secret + ' project', ticketKey: 'NEWKEY', slug: `new-${RUN}`, visibility: 'workspace', queueOwner: caller.id,
    redirectUris: ['https://example.com/callback'], estimateScale: 'fibonacci', secret: 'secret', installationId: 'x', workspace: 'x', documentId: w.document,
    action: 'updateIssue', args: { projectId: home.project, id: ticketId, patch: fields }, branding: null, reason: 'no',
  };
}

function argsFor(fn: Fn, input: Record<string, unknown>): unknown[] {
  const names = /\(([^)]*)\)/.exec(fn.toString())?.[1].split(',').map((p) => p.split('=')[0].trim()) ?? [];
  return names.filter(Boolean).map((name) => {
    if (name === 'formData') {
      const fd = new FormData();
      for (const [k, v] of Object.entries(input)) if (typeof v === 'string') fd.append(k, v);
      return fd;
    }
    return /input|call/.test(name) ? structuredClone(input) : (input[name] ?? null);
  });
}

async function outcome(run: () => unknown) {
  try {
    return { value: await run() };
  } catch (error) {
    return { error };
  }
}

const text = (value: unknown) => JSON.stringify(value, (_k, v) => (v instanceof Map || v instanceof Set ? [...v] : v)) ?? '';
const refused = (r: { value?: unknown; error?: unknown }) => 'error' in r || /"ok":false|"errors?":|"suspended":true/.test(text(r.value));

function* everyAction() {
  for (const [file, module] of Object.entries(actions)) {
    for (const [name, fn] of Object.entries(module)) {
      if (typeof fn === 'function') yield { name: `${file.split('/').pop()!.replace('.ts', '')}.${name}`, fn };
    }
  }
}

/** The few actions where a shared field name means something else. */
const SPECIAL: Record<string, (w: World) => Record<string, unknown>> = {
  'comments.createComment': (w) => ({ parentId: w.comment }),
  'customers.createCustomer': () => ({ status: 'active' }),
  'customers.updateCustomer': () => ({ patch: { status: 'active', name: 'Typed' } }),
  'epic-labels.setEpicLabels': (w) => ({ labelIds: [w.epicLabel] }),
  'move.moveIssueToProject': (w) => ({ ticketId: w.ticket2 }),
  'workspaces.inviteWorkspaceMember': () => ({ role: 'member' }),
  'workspaces.updateWorkspaceMemberRole': () => ({ role: 'admin' }),
};
const run = (name: string, fn: Fn, input: Record<string, unknown>, w: World) => outcome(() => fn(...argsFor(fn, { ...input, ...SPECIAL[name]?.(w) })));

/** The ids a caller could put in a bare `id` field. */
const entityIds = (w: World) =>
  Object.entries(w).flatMap(([key, value]) => (typeof value === 'string' && !['tag', 'secret', 'slug'].includes(key) ? [value] : [])).concat(w.states[0], w.members.member);

async function inParallel<T>(items: T[], work: (item: T) => Promise<void>, width = 8) {
  const queue = [...items];
  await Promise.all(Array.from({ length: width }, async () => { for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item); }));
}

async function actAs(id: string) {
  Object.assign(caller, { id, apiKey: '' });
  if (!id) return;
  const made = await actions['/src/lib/server/actions/api-keys.ts'].createApiKey({ name: 'test' }) as { key: string };
  caller.apiKey = made.key;
}

/** Call every action with every id of `w`, claiming to be in `home`, until it works once. Returns what each answered. */
async function callEveryAction(home: World, w: World, except?: string) {
  const answers: { name: string; answer: string }[] = [];
  await inParallel([...everyAction()].filter(({ name }) => name !== except), async ({ name, fn }) => {
    for (const id of entityIds(w)) {
      const r = await run(name, fn, inputFor(home, w, id, w.ticket), w);
      answers.push({ name, answer: text(r.value) });
      if (home === w && caller.id.startsWith(w.tag) && !refused(r)) break;
    }
  });
  return answers;
}

function fileForm(projectId: string, ticketId: string) {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('ticketId', ticketId);
  form.set('file', new File([PNG], 'typed.png', { type: 'image/png' }));
  return form;
}

/** Page loads and API routes, with their [params] filled in: name → what came back. */
async function openEverything(home: World, w: World, methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
  const byName: Record<string, string> = {
    slug: home.slug, viewId: w.view, dashboardId: w.dashboard, userId: w.users.owner, initiativeId: w.initiative, docId: w.document,
    customerId: w.customer, cycleId: w.cycle, epicId: w.epic, token: 'nope', attachmentId: w.attachment, uploadId: w.upload,
  };
  const got = new Map<string, string>();
  const paramsOf = (file: string) => Object.fromEntries([...file.matchAll(/\[(\w+)\]/g)].map(([, name]) => {
    const value = name === 'id' ? home.project : name === 'key' ? (file.includes('collab') ? `issue:${w.ticket}` : w.issueKey) : byName[name];
    if (!value) throw new Error(`${file}: tell this test what [${name}] is`);
    return [name, value];
  }));
  await inParallel(Object.entries(loads), async ([file, { load }]) => {
    if (!load) return;
    const event = eventFor(paramsOf(file), {}, '/x?q=ticket');
    const parent = async () => {
      const layouts = Object.entries(loads).filter(([f]) => f.endsWith('+layout.server.ts') && f !== file && file.startsWith(f.replace('+layout.server.ts', '')));
      return Object.assign({}, ...(await Promise.all(layouts.map(([, l]) => l.load?.({ ...event, parent: async () => ({}) })))));
    };
    got.set(file.replace('/src/routes', ''), text((await outcome(() => load({ ...event, parent }))).value));
  });
  await inParallel(Object.entries(routes), async ([file, module]) => {
    for (const method of methods) {
      if (!module[method]) continue;
      const input = inputFor(home, w, home.project, w.ticket);
      const graphql = `{ project(id: "${w.project}") { name } issue(id: "${w.ticket}") { title } search(query: "${w.secret}") { title } }`;
      const stop = new AbortController();
      const init: RequestInit = { method, signal: stop.signal };
      if (method === 'POST' && /(attachments|uploads)\/\+server/.test(file)) init.body = fileForm(home.project, w.ticket);
      else if (method !== 'GET') Object.assign(init, { body: JSON.stringify(file.includes('graphql') ? { query: graphql } : input), headers: { 'content-type': 'application/json' } });
      const path = `${file.slice('/src/routes'.length, -'/+server.ts'.length)}?scope=project&id=${w.project}&projectId=${w.project}&format=json&q=ticket&query=${encodeURIComponent(graphql)}`;
      const answer = await outcome(async () => {
        const response = await module[method](eventFor(paramsOf(file), init, path)) as Response;
        setTimeout(() => stop.abort(), 200); // the live stream never ends by itself
        if (!response.headers.get('content-type')?.includes('event-stream')) return `${response.status} ${await response.text()}`;
        const reader = response.body!.getReader();
        const first = [await reader.read(), await reader.read()].map(({ value }) => new TextDecoder().decode(value)).join('');
        return `${response.status} ${first}`;
      });
      got.set(`${method} ${file.replace('/src/routes', '')}`, String(answer.value ?? answer.error));
    }
  });
  return got;
}

const leaking = (got: Map<string, string>, what = SECRET) => [...got].filter(([, answer]) => answer.includes(what)).map(([name]) => name).sort();
/** Routes that answered 2xx. The two open ones hold nothing of anyone. */
const OPEN_TO_ALL = ['GET /api/health/+server.ts', 'POST /api/password-reset/preview/+server.ts'];
const succeeding = (got: Map<string, string>) => [...got].filter(([, answer]) => /^2\d\d /.test(answer)).map(([name]) => name).sort();
/** Pages and routes that open the audit log. */
const auditsOf = (got: Map<string, string>) => [...got].filter(([name, answer]) => name.includes('/audit/') && /^200 |"audit":\{/.test(answer)).map(([name]) => name);
/** Tables where a row that was there before is changed or gone, and tables with new rows. */
function difference(before: string[], after: string[]) {
  const [old, now] = [new Set(before), new Set(after)];
  const tables = (rows: string[]) => [...new Set(rows.map((row) => row.split(' ')[0]))].sort();
  return { touched: tables(before.filter((row) => !now.has(row))), added: tables(after.filter((row) => !old.has(row))) };
}

describe.skipIf(!localDb)('access to other people’s data', { timeout: 60_000 }, () => {
  beforeAll(async () => {
    for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    [actions, loads, routes] = await Promise.all([importAll(files.actions), importAll(files.loads), importAll(files.routes)]);
    [victim, stranger] = await Promise.all([makeWorld(VICTIM, SECRET), makeWorld(STRANGER, `own${RUN}`)]);
  }, 60_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await dropWorlds([VICTIM, STRANGER, `p-${VICTIM}`, `w-${VICTIM}`]);
  });

  it('shows the owner their own data, so an empty answer below means refused', async () => {
    await actAs(victim.users.owner);
    const opened = await openEverything(victim, victim, ['GET']);
    const seen = leaking(opened);
    expect(seen).toEqual(expect.arrayContaining([
      'GET /api/attachments/[attachmentId]/+server.ts', 'GET /api/uploads/[uploadId]/+server.ts', 'GET /api/projects/[id]/export/+server.ts',
      'GET /api/audit/+server.ts', 'GET /api/collab/[key]/+server.ts', 'GET /api/graphql/+server.ts', 'GET /api/v1/issues/[key]/+server.ts',
    ]));
    expect(auditsOf(opened)).toHaveLength(3);
    const found = opened.get('/dashboard/search/+page.server.ts');
    for (const id of [victim.ticket, victim.document]) expect(found).toContain(id);
    expect(seen.length).toBeGreaterThan(50);
  });

  it('gives someone signed out nothing and changes nothing', async () => {
    await actAs('');
    const before = await snapshot(VICTIM);
    const allowed: string[] = [];
    for (const { name, fn } of everyAction()) {
      const r = await run(name, fn, inputFor(victim, victim, victim.ticket, victim.ticket), victim);
      expect(text(r.value), name).not.toContain(SECRET);
      if (!refused(r)) allowed.push(name);
    }
    // The public request form answers success and stores nothing without a valid form stamp; the others read as empty.
    expect(allowed.sort()).toEqual(['editor.suggestIssues', 'favorites.isFavorited', 'intake.submitIntakeRequest', 'notifications.getUnreadNotificationCount']);
    const opened = await openEverything(victim, victim);
    expect(leaking(opened)).toEqual([]);
    expect(succeeding(opened)).toEqual(OPEN_TO_ALL);
    expect(await snapshot(VICTIM)).toEqual(before);
  });

  it.each(['their', 'my own'])('gives a stranger nothing and changes nothing, naming %s project and their ids', async (whose) => {
    await actAs(stranger.users.owner);
    const home = whose === 'their' ? victim : stranger;
    // A favourite is a private bookmark: the id is kept, and never opens anything.
    const rows = async () => (await snapshot(VICTIM)).filter((row) => !row.startsWith('favorite '));
    const before = await rows();
    const answers = await callEveryAction(home, victim);
    expect(answers.filter(({ answer }) => answer.includes(SECRET)).map(({ name }) => name)).toEqual([]);
    const opened = await openEverything(home, victim);
    expect(leaking(opened)).toEqual([]);
    // Beyond the open ones, only routes about the caller (their account, their projects) answer.
    if (home === victim) expect(succeeding(opened)).toEqual([
      ...OPEN_TO_ALL, 'DELETE /api/push/subscriptions/+server.ts', 'GET /api/graphql/+server.ts', 'GET /api/v1/me/+server.ts',
      'GET /api/v1/projects/+server.ts', 'POST /api/graphql/+server.ts',
    ].sort());
    expect(await rows()).toEqual(before);
  });

  // What a role did to the project, and what it saw of the owner's keys and private things. Leaves out the caller's own
  // rows (their API key), except their memberships: nobody gives themselves a higher role.
  async function actionsAs(id: string) {
    await actAs(id);
    const others = async () => (await snapshot(VICTIM)).filter((row) => /^(project|workspace)_member /.test(row) || !row.includes(`"user_id": "${id}"`))
      // An API call notes when its key was used after it answers, so an earlier test's note can arrive during this one.
      .map((row) => row.replace(/"last_used_at": [^,}]+/, ''));
    const before = await others();
    // Leaving would turn the rest into calls by a stranger; ownership.test.ts covers it.
    const answers = await callEveryAction(victim, victim, 'workspaces.leaveWorkspace');
    const opened = await openEverything(victim, victim);
    const hidden = hiddenIn(SECRET);
    return {
      ...difference(before, await others()),
      saw: [...new Set(answers.filter(({ answer }) => answer.includes(hidden)).map(({ name }) => name)), ...leaking(opened, hidden)],
      audit: auditsOf(opened),
    };
  }

  it('lets a guest comment and touch nothing that was there', async () => {
    expect(await actionsAs(victim.users.guest)).toEqual({ touched: [], added: ['activity', 'comment', 'dashboard', 'notification', 'upload'], saw: [], audit: [] });
  });

  it('keeps a member out of access, settings, secrets and other people’s things', async () => {
    const { touched, added, saw, audit } = await actionsAs(victim.users.member);
    expect([...saw, ...audit]).toEqual([]);
    expect(touched).toContain('ticket');
    expect(added).toEqual(expect.arrayContaining(['attachment', 'upload']));
    const guarded = [
      'user', 'session', 'api_key', 'workspace', 'workspace_member', 'workspace_invitation', 'project_member', 'invitation', 'workflow_state',
      'webhook', 'webhook_delivery', 'project_integration', 'slack_installation', 'project_template', 'issue_draft', 'notification', 'upload',
    ];
    expect(guarded.filter((table) => touched.includes(table) || (!['notification', 'upload'].includes(table) && added.includes(table)))).toEqual([]);
  });

  // Last: it adds people to the project and the workspace.
  it.each([
    ['project', '/src/lib/server/actions/join.ts', 'joinProject', 'token', `p-${VICTIM}`],
    ['workspace', '/src/lib/server/actions/workspaces.ts', 'acceptWorkspaceInvite', 'wstoken', `w-${VICTIM}`],
  ])('lets only the person a %s invitation was sent to use it', async (kind, file, name, token, invited) => {
    const accept = () => outcome(() => actions[file][name](...argsFor(actions[file][name], { token: `${hiddenIn(SECRET)}-${token}` })));
    const memberships = async (id: string) => (await snapshot(VICTIM)).filter((row) => row.startsWith(`${kind}_member `) && row.includes(`"${id}"`)).length;
    await actAs(stranger.users.owner);
    await accept();
    expect(await memberships(stranger.users.owner)).toBe(0);
    await db.insert(users).values({ id: invited, name: invited, email: `${invited}@test.local`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await actAs(invited);
    await accept();
    expect(await memberships(invited)).toBe(1);
  });
});
