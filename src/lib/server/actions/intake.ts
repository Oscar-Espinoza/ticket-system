// Intake form: admin settings (enable / rotate the public token) and the public
// submission action. The submission is unauthenticated — the token IS the
// credential — so it only ever reveals the project name, silently drops likely
// spam (honeypot, too-fast submits) and caps the rate per project.

import { formatNumber, m } from '@/lib/i18n';
import { and, count, eq, gte } from 'drizzle-orm';

import { db } from '@/lib/db';
import { customerRequests, projects } from '@/db/schema';
import { projectStatesQuery } from '@/lib/workflow-server';
import { authorizeProjectAction } from '@/lib/action-auth';
import { matchCustomerByEmail } from '@/lib/customers';
import { createIssue, SYSTEM_ACTOR, TITLE_MAX } from '@/lib/issue-service';
import { stripMentions } from '@/lib/mentions';
import { defaultNewIssueState, firstStateOfType } from '@/lib/workflow';
import { appUrl } from '@/lib/integrations/app-url';
import { checkFormStamp, generateIntakeToken } from '@/lib/integrations/intake';
import { derivedUuid } from '@/lib/server/secrets';
import { EMAIL_RE, fail, failFields, refreshesData, trimmed, type ActionResult } from '@/lib/server/action-kit';

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 20;
const NAME_MAX = 100;
const EMAIL_MAX = 200;
const DESCRIPTION_MAX = 8000;

const intakeUrl = (token: string) => `${appUrl()}/request/${token}`;

async function setToken(projectId: string, token: string | null): Promise<ActionResult<{ url: string | null }>> {
  const gate = await authorizeProjectAction(projectId, 'admin');
  if (!gate.ok) return gate;
  await db
    .update(projects)
    .set({ intakeToken: token, updatedAt: new Date() })
    .where(eq(projects.id, projectId));
  refreshesData();
  return { ok: true, url: token ? intakeUrl(token) : null };
}

export async function setIntakeEnabled(input: {
  projectId: string;
  enabled: boolean;
}): Promise<ActionResult<{ url: string | null }>> {
  return setToken(input?.projectId, input?.enabled ? generateIntakeToken() : null);
}

/** New public link; the old one (and any embeds of it) stops working. */
export async function rotateIntakeToken(input: {
  projectId: string;
}): Promise<ActionResult<{ url: string | null }>> {
  return setToken(input?.projectId, generateIntakeToken());
}

// ---------------------------------------------------------------------------
// Public submission
// ---------------------------------------------------------------------------

export type IntakeField = 'name' | 'email' | 'title' | 'description';

// Users can't @mention from outside: flatten mention tokens to plain text.
const clean = (value: string) => stripMentions(value);

export type IntakeRequest = Record<IntakeField, string> & { token: string; stamp: string; website: string };

/** The public form; `website` is its hidden trap field and `stamp` says when it was opened. */
export async function submitIntakeRequest(input: IntakeRequest): Promise<ActionResult<object, IntakeField>> {
  const values = {
    name: clean(trimmed(input?.name)),
    email: trimmed(input?.email),
    title: clean(trimmed(input?.title)),
    description: clean(trimmed(input?.description)),
  };
  const token = trimmed(input?.token);

  // Spam gets a normal-looking success so bots learn nothing.
  const stamp = checkFormStamp(input?.stamp);
  if (trimmed(input?.website) || stamp === 'too-fast' || stamp === 'invalid') return { ok: true };
  if (stamp === 'expired') return fail(m.settings_err_intake_stale());

  const refused = failFields({
    name: values.name.length > NAME_MAX && m.settings_err_intake_name({ max: NAME_MAX }),
    email: !values.email
      ? m.settings_err_intake_email_required()
      : (values.email.length > EMAIL_MAX || !EMAIL_RE.test(values.email)) && m.settings_err_intake_email(),
    title: !values.title
      ? m.settings_err_intake_summary()
      : values.title.length > TITLE_MAX && m.settings_err_intake_summary_max({ max: TITLE_MAX }),
    description:
      values.description.length > DESCRIPTION_MAX &&
      m.settings_err_intake_details_max({ max: formatNumber(DESCRIPTION_MAX) }),
  });
  if (refused) return refused;
  if (!token) return fail(m.settings_err_intake_closed());

  const since = new Date(Date.now() - RATE_WINDOW_MS);
  const [[project], [recent]] = await Promise.all([
    db
      .select({ id: projects.id, triageEnabled: projects.triageEnabled })
      .from(projects)
      .where(eq(projects.intakeToken, token))
      .limit(1),
    db
      .select({ total: count() })
      .from(customerRequests)
      .innerJoin(projects, eq(customerRequests.projectId, projects.id))
      .where(and(eq(projects.intakeToken, token), gte(customerRequests.createdAt, since))),
  ]);
  if (!project) return fail(m.settings_err_intake_closed());
  if (recent.total >= RATE_MAX) {
    return fail(m.settings_err_intake_busy());
  }

  const states = await projectStatesQuery(project.id);
  const state =
    (project.triageEnabled ? firstStateOfType(states, 'triage') : undefined) ??
    defaultNewIssueState(states);

  const who = values.name ? `${values.name} (${values.email})` : values.email;
  const description = [values.description, `---\n_Submitted through the intake form by ${who}._`]
    .filter(Boolean)
    .join('\n\n');

  // The same form sent again (a retry after an error, a double click) gives the
  // same id, so it finishes the first attempt instead of adding a second issue.
  const id = derivedUuid(JSON.stringify([project.id, input.stamp, values]), 'intake form');
  const result = await createIssue(SYSTEM_ACTOR, project.id, {
    title: values.title,
    description,
    ...(state ? { stateId: state.id } : {}),
  }, { id });
  if (!result.ok) {
    console.error('[intake] createIssue failed', result.error);
    return fail(m.auth_login_generic());
  }

  // A known customer's domain links the request to them. Best effort: the
  // issue already exists, so a failed lookup must not fail the submission.
  const customer = await matchCustomerByEmail(project.id, values.email).catch((err) => {
    console.error('[intake] customer match failed', err);
    return null;
  });

  await db.insert(customerRequests).values({
    id,
    projectId: project.id,
    ticketId: result.issue.id,
    customerId: customer?.id ?? null,
    source: 'intake',
    name: values.name || null,
    email: values.email,
    body: values.description || values.title,
    createdAt: new Date(),
  }).onConflictDoNothing();

  return { ok: true };
}
