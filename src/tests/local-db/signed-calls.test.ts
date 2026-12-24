// Addresses anyone can call, trusted only for the secret the sender knows:
// each takes the right one and refuses a wrong or missing one.
// GitHub's receiver is covered in vcs-inbound.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RequestHandler } from '@sveltejs/kit';

vi.mock('@/lib/kit/request', async (orig) => ({ ...(await orig<typeof import('@/lib/kit/request')>()), after: () => {} }));
vi.mock('@/lib/cron', () => ({ runDailyJobs: async () => ({}) }));

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { projectIntegrations, projects } from '@/db/schema';
import { hmacHex } from '@/lib/server/secrets';
import { GET as cron } from '../../routes/api/cron/daily/+server';
import { POST as slackCommand } from '../../routes/api/slack/commands/+server';
import { POST as slackEvent } from '../../routes/api/slack/events/+server';
import { POST as slackButton } from '../../routes/api/slack/interactivity/+server';
import { POST as bitbucket } from '../../routes/api/webhooks/bitbucket/[integrationId]/+server';
import { POST as gitlab } from '../../routes/api/webhooks/gitlab/[integrationId]/+server';
import { POST as sentry } from '../../routes/api/webhooks/sentry/[integrationId]/+server';
import { localDb, makeProject, makeUser } from './fixtures';

const SECRET = 'the-right-secret';
const BODY = '{"type":"nothing"}';
const now = () => String(Math.floor(Date.now() / 1000));
const slack = (secret: string, at = now()) => ({ 'x-slack-request-timestamp': at, 'x-slack-signature': `v0=${hmacHex(`v0:${at}:${BODY}`, secret)}` });

type Call = [name: string, handler: unknown, headers: (secret: string) => Record<string, string>];
const calls: Call[] = [
  ['gitlab', gitlab, (secret) => ({ 'x-gitlab-token': secret })],
  ['bitbucket', bitbucket, (secret) => ({ 'x-hub-signature': `sha256=${hmacHex(BODY, secret)}` })],
  ['sentry', sentry, (secret) => ({ 'sentry-hook-signature': hmacHex(BODY, secret) })],
  ['slack command', slackCommand, slack],
  ['slack event', slackEvent, slack],
  ['slack button', slackButton, slack],
  ['daily jobs', cron, (secret) => ({ authorization: `Bearer ${secret}` })],
];

describe.skipIf(!localDb)('calls that carry a secret', () => {
  let projectId: string;
  const ids: Record<string, string> = { gitlab: crypto.randomUUID(), bitbucket: crypto.randomUUID(), sentry: crypto.randomUUID() };
  beforeAll(async () => {
    for (const name of ['CRON_SECRET', 'SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET']) vi.stubEnv(name, SECRET);
    projectId = await makeProject(await makeUser('signed'), 'SIG');
    for (const provider of ['gitlab', 'bitbucket', 'sentry'] as const) {
      const at = new Date();
      await db.insert(projectIntegrations).values({ id: ids[provider], projectId, provider, token: 'x', secret: SECRET, config: { repo: 'g/r' } as never, createdAt: at, updatedAt: at });
    }
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await db.delete(projects).where(eq(projects.id, projectId));
  });

  const send = async (handler: unknown, provider: string, headers: Record<string, string>) => {
    const isGet = handler === cron;
    const request = new Request('http://localhost/x', { method: isGet ? 'GET' : 'POST', headers, body: isGet ? undefined : BODY });
    return ((await (handler as RequestHandler)({ request, params: { integrationId: ids[provider] } } as never)) as Response).status;
  };

  it.each(calls)('%s: only with the right secret', async (name, handler, headers) => {
    expect(await send(handler, name, headers('a-wrong-secret'))).toBe(401);
    expect(await send(handler, name, {})).toBe(401);
    expect(await send(handler, name, headers(SECRET))).not.toBe(401);
  });

  it('slack: not an old request sent again', async () => {
    expect(await send(slackEvent, '', slack(SECRET, String(Number(now()) - 3600)))).toBe(401);
  });
});
