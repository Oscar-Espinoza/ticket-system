// A full copy of everything a customer can own (one row per kind of thing),
// used by foreign-access.test.ts to act as a stranger or a guest against it.
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db';

/** Insert plain rows by column name; Postgres casts dates, enums, json and arrays. */
async function put(table: string, row: Record<string, unknown>) {
  const cols = sql.join(Object.keys(row).map((c) => sql.identifier(c)), sql`, `);
  const name = sql.identifier(table);
  await db.execute(
    sql`insert into ${name} (${cols}) select ${cols} from jsonb_populate_record(null::${name}, ${JSON.stringify(row)}::jsonb)`,
  );
}

export type World = Awaited<ReturnType<typeof makeWorld>>;

/** What a key, a token or something private to the owner contains; it contains `secret` too. */
export const hiddenIn = (secret: string) => `${secret}-hidden`;

/** Ids start with `tag`; every text a person typed contains `secret`. */
export async function makeWorld(tag: string, secret: string) {
  const at = new Date(Date.now() - 86_400_000).toISOString().slice(0, 23);
  const later = '2099-01-01T00:00:00';
  const id = (kind: string) => `${tag}-${kind}`;
  const text = (kind: string) => `${secret} ${kind}`;
  const hidden = (kind: string) => `${hiddenIn(secret)}-${kind}`;
  const created = { created_at: at };
  const stamps = { created_at: at, updated_at: at };

  const user = id('user');
  const guest = id('guest');
  const member = id('member');
  for (const u of [user, guest, member]) {
    await put('user', { id: u, name: text(u), email: `${u}@test.local`, email_verified: true, ...stamps });
  }
  await put('session', { id: id('session'), token: hidden('session'), user_id: user, expires_at: later, ...stamps });
  await put('api_key', { id: id('apikey'), user_id: user, name: hidden('key'), prefix: 'x', key_hash: hidden('hash'), ...created });

  const workspace = id('workspace');
  await put('workspace', { id: workspace, name: text('workspace'), slug: `${tag}-slug`, owner_id: user, ...stamps });
  await put('workspace_member', { id: id('wsowner'), workspace_id: workspace, user_id: user, role: 'owner', ...created });
  await put('workspace_member', { id: id('wsmember'), workspace_id: workspace, user_id: member, role: 'member', ...created });
  const workspaceInvitation = id('wsinvite');
  await put('workspace_invitation', { id: workspaceInvitation, workspace_id: workspace, email: `w-${tag}@test.local`, role: 'member', token: hidden('wstoken'), expires_at: later, ...created });
  const initiative = id('initiative');
  await put('initiative', { id: initiative, workspace_id: workspace, owner_id: user, name: text('initiative'), ...stamps });

  const project = id('project');
  const ticketKey = tag.replace(/[^a-z]/gi, '').slice(0, 10).toUpperCase();
  await put('project', {
    id: project, name: text('project'), ticket_key: ticketKey, ticket_counter: 9,
    owner_id: user, workspace_id: workspace, description: text('about'), intake_token: `${secret}-intake`,
    slack_webhook_url: `https://hooks.slack.com/services/${hidden('slack')}`, github_webhook_secret: hidden('hook'), ...stamps,
  });
  const members = { owner: id('pmowner'), guest: id('pmguest'), member: id('pmmember') };
  await put('project_member', { id: members.owner, project_id: project, user_id: user, role: 'owner', ...created });
  await put('project_member', { id: members.guest, project_id: project, user_id: guest, role: 'guest', ...created });
  await put('project_member', { id: members.member, project_id: project, user_id: member, role: 'member', ...created });
  const invitation = id('invite');
  await put('invitation', { id: invitation, project_id: project, email: `p-${tag}@test.local`, role: 'member', token: hidden('token'), expires_at: later, ...created });

  const state = id('state');
  const states = [state, id('state-triage'), id('state-done'), id('state-canceled')];
  const types = ['unstarted', 'triage', 'completed', 'canceled'];
  for (const [i, type] of types.entries()) {
    await put('workflow_state', { id: states[i], project_id: project, name: text(type), type, color: '#888888', position: i, ...created });
  }
  const label = id('label');
  await put('label', { id: label, project_id: project, name: text('label'), color: '#888888', ...created });
  const cycle = id('cycle');
  await put('cycle', { id: cycle, project_id: project, number: 1, name: text('cycle'), starts_at: at, ends_at: later, ...created });
  const epic = id('epic');
  const epic2 = id('epic2');
  for (const e of [epic, epic2]) await put('epic', { id: e, project_id: project, name: text(e), description: text('epic'), ...stamps });
  const milestone = id('milestone');
  await put('milestone', { id: milestone, epic_id: epic, name: text('milestone'), ...created });
  const epicUpdate = id('epicupdate');
  await put('epic_update', { id: epicUpdate, epic_id: epic, author_id: user, health: 'on_track', body: text('update'), ...created });
  const epicLabel = id('epiclabel');
  await put('epic_label', { id: epicLabel, project_id: project, name: text('epic label'), color: '#888888', ...created });
  const epicRelation = id('epicrelation');
  await put('epic_relation', { id: epicRelation, epic_id: epic, related_epic_id: epic2, type: 'blocks', ...created });

  const ticket = id('ticket');
  const ticket2 = id('ticket2');
  const triage = id('ticket-triage');
  const trashed = id('ticket-trashed');
  for (const [i, t] of [ticket, ticket2, triage, trashed].entries()) {
    await put('ticket', {
      id: t, project_id: project, ticket_number: i + 1, title: text(t), description: text('description'), creator_id: user,
      state_id: t === triage ? states[1] : state, sort_order: i, deleted_at: t === trashed ? at : null, ...stamps,
    });
  }
  await put('issue_label', { ticket_id: ticket, label_id: label });
  const relation = id('relation');
  await put('issue_relation', { id: relation, ticket_id: ticket, related_ticket_id: ticket2, type: 'related', ...created });
  await put('issue_subscriber', { ticket_id: ticket, user_id: user, ...created });
  const comment = id('comment');
  await put('comment', { id: comment, ticket_id: ticket, author_id: user, body: text('comment'), ...stamps });
  const attachment = id('attachment');
  await put('attachment', { id: attachment, ticket_id: ticket, uploader_id: user, kind: 'file', title: text('file'), content_type: 'text/plain', size: 6, ...created });
  await put('attachment_blob', { attachment_id: attachment, data_base64: Buffer.from(secret).toString('base64') });
  const upload = id('upload');
  await put('upload', { id: upload, project_id: project, uploader_id: user, filename: text('image'), content_type: 'image/png', size: 6, data_base64: Buffer.from(secret).toString('base64'), ...created });
  await put('activity', { id: id('activity'), project_id: project, ticket_id: ticket, actor_id: user, type: 'issue.created', data: { key: 'X-1', title: text('activity') }, ...created });
  const pullRequest = id('pr');
  await put('github_pull_request', { id: pullRequest, project_id: project, ticket_id: ticket, repo: 'o/r', number: 1, title: text('pr'), url: 'https://github.com/o/r/pull/1', state: 'open', ...stamps });
  const customer = id('customer');
  await put('customer', { id: customer, project_id: project, name: text('customer'), notes: text('notes'), ...stamps });
  const customerRequest = id('request');
  await put('customer_request', { id: customerRequest, project_id: project, ticket_id: ticket, customer_id: customer, name: text('requester'), email: `c-${tag}@test.local`, body: text('request'), source: 'intake', ...created });
  const template = id('template');
  await put('issue_template', { id: template, project_id: project, name: text('template'), description: text('template'), ...stamps });
  const draft = id('draft');
  await put('issue_draft', { id: draft, user_id: user, project_id: project, title: hidden('draft'), description: hidden('draft'), ...stamps });
  const notification = id('notification');
  await put('notification', { id: notification, user_id: user, project_id: project, ticket_id: ticket, type: 'issue.assigned', data: { title: hidden('notification') }, ...created });
  const view = id('view');
  await put('saved_view', { id: view, owner_id: user, project_id: project, name: text('view'), shared: true, ...stamps });
  const dashboard = id('dashboard');
  await put('dashboard', { id: dashboard, owner_id: user, project_id: project, name: text('dashboard'), shared: true, ...stamps });
  const document = id('document');
  await put('document', { id: document, project_id: project, title: text('document'), content: text('about a ticket'), created_by_id: user, ...stamps });
  await put('collab_doc', { key: `doc:${document}`, state_base64: 'AAA=', updated_at: at });
  await put('collab_doc', { key: `issue:${ticket}`, state_base64: 'AAA=', updated_at: at });
  const projectTemplate = id('ptemplate');
  await put('project_template', { id: projectTemplate, owner_id: user, name: text('project template'), ...stamps });
  const recurring = id('recurring');
  await put('recurring_issue', { id: recurring, project_id: project, created_by_id: user, title: text('recurring'), schedule: { freq: 'daily', interval: 1, start: '2026-01-01' }, next_run_at: later, ...stamps });
  const webhook = id('webhook');
  await put('webhook', { id: webhook, project_id: project, url: `https://example.com/${hidden('url')}`, secret: hidden('whsec'), enabled: false, ...created });
  const delivery = id('delivery');
  await put('webhook_delivery', { id: delivery, webhook_id: webhook, event_type: 'issue.created', payload: { title: hidden('delivery') }, ...created });
  const integration = id('integration');
  await put('project_integration', { id: integration, project_id: project, provider: 'gitlab', token: hidden('gitlab'), secret: hidden('gitlab-secret'), config: { repo: 'g/r' }, ...stamps });
  const team = id('slackteam');
  await put('slack_installation', { id: id('slack'), team_id: team, team_name: text('slack'), bot_token: hidden('bot'), installed_by_id: user, default_project_id: project, ...stamps });

  return {
    tag, secret, users: { owner: user, guest, member }, workspace, slug: `${tag}-slug`, members, states,
    project, ticket, ticket2, triage, trashed, comment, attachment, upload, label, cycle, epic, epic2, milestone, epicUpdate,
    epicLabel, epicRelation, relation, pullRequest, customer, customerRequest, template, draft, notification, view, dashboard,
    document, projectTemplate, recurring, webhook, delivery, integration, team, initiative, invitation, workspaceInvitation,
    session: id('session'), apiKey: id('apikey'), issueKey: `${ticketKey}-1`,
  };
}

/** Every row of every table that mentions `tag`, as `table {json}`. */
export async function snapshot(tag: string) {
  const tables = (await db.execute(sql`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).rows as { t: string }[];
  const rows = await Promise.all(
    tables.map(async ({ t }) => {
      const r = await db.execute(sql`select to_jsonb(x)::text as row from ${sql.identifier(t)} x where to_jsonb(x)::text like ${`%${tag}%`} order by 1`);
      return (r.rows as { row: string }[]).map(({ row }) => `${t} ${row}`);
    }),
  );
  return rows.flat();
}

export async function dropWorlds(tags: string[]) {
  for (const tag of tags) {
    const like = `${tag}%`;
    await db.execute(sql`delete from project where id like ${like} or owner_id like ${like}`);
    await db.execute(sql`delete from workspace where id like ${like} or owner_id like ${like}`);
    await db.execute(sql`delete from slack_installation where team_id like ${like}`);
    await db.execute(sql`delete from collab_doc where key like ${`%:${like}`}`);
    await db.execute(sql`delete from "user" where id like ${like}`);
  }
}
