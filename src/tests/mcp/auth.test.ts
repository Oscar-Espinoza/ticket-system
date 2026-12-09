// /mcp authentication (401 challenge, metadata, JWT audience/expiry/tampering,
// consent/disable revocation, opaque/API key, scope, refresh rotation, URL config).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';

vi.mock('@/lib/kit/request', async (orig) => ({ ...(await orig<typeof import('@/lib/kit/request')>()), after: () => undefined }));

import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { apiKeys, oauthClients, oauthConsents } from '@/db/schema';
import { authenticateApiRequest, generateApiKey } from '@/lib/api-auth';
import { appUrl } from '@/lib/integrations/app-url';
import { handleMcpPost } from '@/lib/server/mcp/http';
import { protectedResourceMetadata } from '@/lib/server/mcp/metadata';
import { MCP_MISCONFIGURED, mcpConfig, mcpUrl } from '@/lib/server/mcp/urls';
import { localDb } from '../local-db/guard';
import { AUTH_ORIGIN, authorize, authRequest, refresh, registerPublicClient, signUp } from './oauth-flow';

const mcpRequest = (token: string | null, method = 'tools/list', params?: Record<string, unknown>) =>
  handleMcpPost(
    new Request(mcpUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18', ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params && { params }) }),
    }),
  );
const challengeOf = (res: Response) => res.headers.get('www-authenticate') ?? '';

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('mcpConfig URL consistency', () => {
  it('accepts matching/normalized URLs and refuses split URLs without leaking them', async () => {
    const [server] = (await protectedResourceMetadata()).authorization_servers;
    expect(server).toBe(`${appUrl()}/api/auth`);

    vi.stubEnv('PUBLIC_APP_URL', 'https://tickets.example.com/');
    vi.stubEnv('BETTER_AUTH_URL', 'https://tickets.example.com');
    expect(mcpConfig()).toEqual({ ok: true });
    expect(mcpUrl()).toBe('https://tickets.example.com/mcp');
    vi.stubEnv('PUBLIC_APP_URL', 'https://Tickets.Example.com:443/');
    expect(mcpConfig()).toEqual({ ok: true });

    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('BETTER_AUTH_URL', 'https://auth.internal.example');
    expect(mcpConfig()).toEqual({ ok: false, error: MCP_MISCONFIGURED });
    expect(mcpConfig()).toEqual({ ok: false, error: MCP_MISCONFIGURED });
    expect(MCP_MISCONFIGURED).not.toContain('example');
    expect(log).toHaveBeenCalledTimes(1);
  });
});

describe.skipIf(!localDb)('MCP authentication', () => {
  let user: { cookie: string; userId: string };
  let clientId: string;

  beforeAll(async () => {
    user = await signUp('mcp-auth');
    clientId = await registerPublicClient();
  });

  it('serves 401 challenge, protected-resource metadata, and AS openid-configuration', async () => {
    const res = await mcpRequest(null);
    expect(res.status).toBe(401);
    expect(challengeOf(res)).toBe(`Bearer resource_metadata="${AUTH_ORIGIN}/.well-known/oauth-protected-resource/mcp", scope="read write"`);
    expect(res.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate');

    expect(await protectedResourceMetadata()).toMatchObject({
      resource: `${AUTH_ORIGIN}/mcp`,
      authorization_servers: [`${AUTH_ORIGIN}/api/auth`],
      scopes_supported: ['read', 'write'],
    });

    const asMeta = (await (await authRequest('/.well-known/openid-configuration')).json()) as Record<string, unknown>;
    expect(asMeta).toMatchObject({ issuer: `${AUTH_ORIGIN}/api/auth`, registration_endpoint: `${AUTH_ORIGIN}/api/auth/oauth2/register`, code_challenge_methods_supported: ['S256'] });
    expect(asMeta.token_endpoint_auth_methods_supported).toContain('none');
    expect(asMeta.scopes_supported).toContain('offline_access');
  });

  it('accepts valid MCP JWTs (rejected by /api/v1), enforces card vs loopback shape, and rejects bad JWTs', async () => {
    const tokens = await authorize(user.cookie, clientId);
    expect(tokens.access_token.split('.')).toHaveLength(3);
    const ok = await mcpRequest(tokens.access_token);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { result: { tools: unknown[] } }).result.tools.length).toBe(12);
    expect((await authenticateApiRequest(new Request(`${AUTH_ORIGIN}/api/v1/me`, { headers: { authorization: `Bearer ${tokens.access_token}` } }))).ok).toBe(false);

    // View host vs loopback structuredContent rule.
    const claudeCb = 'https://claude.ai/api/mcp/auth_callback';
    const cardTok = await authorize(user.cookie, await registerPublicClient(claudeCb), 'read', mcpUrl(), claudeCb);
    const listOf = async (tok: string) => ((await (await mcpRequest(tok, 'tools/call', { name: 'list_projects', arguments: {} })).json()) as { result: Record<string, unknown> }).result;
    expect((await listOf(cardTok.access_token)).structuredContent).toEqual({ view: 'project-list', projects: [] });
    expect(await listOf(tokens.access_token)).not.toHaveProperty('structuredContent');

    // Wrong audience, expired, tampered, and session JWTs all rejected.
    const sign = (payload: Record<string, unknown>) => auth.api.signJWT({ body: { payload } }).then((r) => (r as { token: string }).token);
    const now = Math.floor(Date.now() / 1000);
    const base = { sub: user.userId, azp: clientId, scope: 'read write', iss: `${AUTH_ORIGIN}/api/auth` };
    const good = await sign({ ...base, aud: mcpUrl(), exp: now + 600 });
    expect((await mcpRequest(good)).status).toBe(200);
    const [h, p, s] = good.split('.');
    const tampered = [h, Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), sub: 'other' })).toString('base64url'), s].join('.');
    const sessionJwt = ((await (await authRequest('/token', { cookie: user.cookie })).json()) as { token: string }).token;
    for (const bad of [
      await sign({ ...base, aud: `${AUTH_ORIGIN}/api/auth`, exp: now + 600 }),
      await sign({ ...base, aud: mcpUrl(), iat: now - 7200, exp: now - 3600 }),
      tampered,
      sessionJwt,
    ]) {
      const r = await mcpRequest(bad);
      expect(r.status).toBe(401);
      expect(challengeOf(r)).toContain('error="invalid_token"');
    }
  });

  it('revokes JWT on client disable/consent delete, accepts opaque+API key, enforces scope & rotates refresh tokens', async () => {
    const otherClient = await registerPublicClient();
    const tokens = await authorize(user.cookie, otherClient);
    expect((await mcpRequest(tokens.access_token)).status).toBe(200);
    await db.update(oauthClients).set({ disabled: true }).where(eq(oauthClients.clientId, otherClient));
    expect((await mcpRequest(tokens.access_token)).status).toBe(401);
    await db.update(oauthClients).set({ disabled: false }).where(eq(oauthClients.clientId, otherClient));
    await db.delete(oauthConsents).where(and(eq(oauthConsents.clientId, otherClient), eq(oauthConsents.userId, user.userId)));
    expect((await mcpRequest(tokens.access_token)).status).toBe(401);

    // Opaque token + personal API key + read-only insufficient_scope.
    const opaque = await authorize(user.cookie, clientId, 'read write', null);
    expect(opaque.access_token).not.toContain('.');
    expect((await mcpRequest(opaque.access_token)).status).toBe(200);
    const { key, prefix, hash } = generateApiKey();
    await db.insert(apiKeys).values({ id: crypto.randomUUID(), userId: user.userId, name: 'k', prefix, keyHash: hash, createdAt: new Date() });
    expect((await mcpRequest(key)).status).toBe(200);

    const ro = await authorize(user.cookie, clientId, 'read');
    const roRes = ((await (await mcpRequest(ro.access_token, 'tools/call', { name: 'create_issue', arguments: { project: 'X', title: 'x' } })).json()) as { result: { isError: boolean; _meta: Record<string, string[]> } }).result;
    expect(roRes.isError).toBe(true);
    expect(roRes._meta['mcp/www_authenticate'][0]).toMatch(/error="insufficient_scope", scope="write"/);

    // Refresh token rotation invalidates old token.
    const rotatable = await authorize(user.cookie, clientId);
    const first = await refresh(clientId, rotatable.refresh_token!);
    expect(first.status).toBe(200);
    const rotated = (await first.json()) as { access_token: string; refresh_token: string };
    expect(rotated.refresh_token).not.toBe(rotatable.refresh_token);
    expect((await mcpRequest(rotated.access_token)).status).toBe(200);
    expect((await refresh(clientId, rotatable.refresh_token!)).status).toBeGreaterThanOrEqual(400);
  });
});
