// MCP Dynamic Client Registration policy (allowlisted redirects, public-only
// coercion, XSS URL checks, closed Better Auth endpoints, stale client cleanup).
import { describe, expect, it, vi } from 'vitest';
import { eq, inArray } from 'drizzle-orm';

import { db } from '@/lib/db';
import { auth } from '@/lib/auth';
import { oauthAccessTokens, oauthClients, oauthConsents } from '@/db/schema';
import { BATCH as CLEANUP_BATCH, run as cleanup } from '@/lib/cron/jobs/oauth-dcr-cleanup';
import { DYNAMIC_REGISTRATION, isAllowedRedirect, isDynamicClient, rendersViews } from '@/lib/server/mcp/register';
import { localDb } from '../local-db/guard';
import { authRequest, register, signUp } from './oauth-flow';

const publicClient = (redirect: string, extra: Record<string, unknown> = {}) => ({
  client_name: 'Claude', redirect_uris: [redirect], token_endpoint_auth_method: 'none',
  grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], ...extra,
});
const stored = async (clientId: string) => (await db.select().from(oauthClients).where(eq(oauthClients.clientId, clientId)))[0];

describe.skipIf(!localDb)('MCP dynamic client registration', () => {
  it('enforces canonical redirect allowlist, view hosts, and DCR HTTP policy', async () => {
    for (const ok of [
      'https://claude.ai/api/mcp/auth_callback', 'https://chatgpt.com/connector_platform_oauth_redirect',
      'https://chatgpt.com/connector/oauth/abc123_DEF-9', 'http://localhost:53122/callback',
      'http://127.0.0.1:6274/oauth/callback', 'http://localhost:1234', 'http://127.0.0.1:1234',
    ]) expect(isAllowedRedirect(ok), ok).toBe(true);

    for (const bad of [
      'https://evil.example/callback', 'https://claude.ai.evil.example/api/mcp/auth_callback',
      'https://chatgpt.com/connector/oauth/../../steal', 'http://localhost.evil.example/callback',
      'https://localhost:3000/callback', 'http://user@localhost:3000/callback', 'http://localhost\\@evil.com/cb',
      'HTTP://localhost:3000/callback', 'http://localhost:3000/a/../callback', 'http://localhost.:1234',
      'https://claude.ai', 'http://localhost:1234?next=https://evil.example', 'http://localhost.example.com:1234/cb',
      'http://127.0.0.1.example.com:1234/cb', 'http://localhost:1234@example.com/cb', 'http://[::1]:1234/cb',
      'http://LOCALHOST:1234/cb', 'http://localhost:80/cb', 'http://localhost:01234/cb', 'http://127.1:1234/cb',
      'http://0x7f000001:1234/cb', 'http://2130706433:1234/cb', ' http://localhost:1234/cb',
      'http://localhost:1234/cb ', 'http://localhost:1234?', 'http://localhost:1234#',
      'http://localhost:1234/cb#', 'https://localhost:1234', 'https://claude.ai/api/mcp/auth_callback/',
    ]) expect(isAllowedRedirect(bad), bad).toBe(false);

    // End-to-end DCR HTTP checks: allow, refuse, downgrade confidential→public, custom MCP_VIEW_REDIRECT_URIS.
    const okRes = await register(publicClient('https://claude.ai/api/mcp/auth_callback', { token_endpoint_auth_method: 'client_secret_post', client_uri: 'https://claude.ai', logo_uri: 'https://claude.ai/logo.png' }));
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { client_id: string; client_secret?: string; token_endpoint_auth_method: string };
    expect(body.client_secret).toBeUndefined();
    expect(body.token_endpoint_auth_method).toBe('none');
    const row = await stored(body.client_id);
    expect(row.public).toBe(true);
    expect(isDynamicClient(row.metadata)).toBe(true);

    expect((await register(publicClient('https://evil.example/cb'))).status).toBe(400);
    for (const extra of [{ token_endpoint_auth_method: 'private_key_jwt' }, { type: 'web' }, { grant_types: ['client_credentials'] }, { post_logout_redirect_uris: ['https://example.com/'] }, { client_uri: 'javascript:alert(1)' }, { logo_uri: 'data:text/html,x' }, { policy_uri: 'http://example.com/' }]) {
      expect((await register(publicClient('http://localhost:4000/cb', extra))).status, JSON.stringify(extra)).toBe(400);
    }

    expect(rendersViews(['https://claude.ai/api/mcp/auth_callback'])).toBe(true);
    expect(rendersViews(['https://claude.ai/api/mcp/auth_callback', 'http://localhost:53122/callback'])).toBe(false);
    const custom = 'https://cards.example/oauth/callback';
    expect((await register(publicClient(custom))).status).toBe(400);
    vi.stubEnv('MCP_VIEW_REDIRECT_URIS', `https://other.example/cb, ${custom}`);
    try {
      expect(rendersViews([custom])).toBe(true);
      expect((await register(publicClient(custom))).status).toBe(200);
    } finally { vi.unstubAllEnvs(); }
  });

  it("closes Better Auth's direct client endpoints over HTTP and validates URLs via auth.api", async () => {
    const { cookie } = await signUp('client-writes');
    const body = { client_name: 'X', redirect_uris: ['https://example.com/cb'], client_uri: 'https://example.com' };
    for (const path of ['/oauth2/create-client', '/oauth2/update-client']) {
      expect((await authRequest(path, { method: 'POST', cookie, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status).toBe(404);
    }
    const headers = new Headers({ cookie });
    await expect(auth.api.createOAuthClient({ headers, body: { ...body, client_uri: 'javascript:alert(1)' } })).rejects.toMatchObject({ body: { error: 'invalid_client_metadata' } });
    const created = await auth.api.createOAuthClient({ headers, body });
    await expect(auth.api.updateOAuthClient({ headers, body: { client_id: created.client_id, update: { policy_uri: 'javascript:alert(1)' } } })).rejects.toMatchObject({ body: { error: 'invalid_client_metadata' } });
    expect((await stored(created.client_id)).policy).toBeNull();
  });

  it('cleans up unused/stale dynamic clients in bounded batches while preserving active & manual clients', async () => {
    const now = new Date();
    const age = (days: number) => new Date(now.getTime() - days * 86_400_000);
    const mk = (prefix: string, createdAt: Date, dyn = true) => ({
      id: crypto.randomUUID(), clientId: `${prefix}-${crypto.randomUUID()}`, name: prefix,
      redirectUris: ['http://localhost:4100/cb'], public: true,
      ...(dyn ? { metadata: { registration: DYNAMIC_REGISTRATION } } : {}),
      createdAt, updatedAt: createdAt,
    });
    const rows = [mk('stale', age(31)), mk('fresh', now), mk('unused', age(2)), mk('consented', age(2)), mk('token', age(2)), mk('manual', age(31), false)];
    const [stale, fresh, unused, consented, withToken, manual] = rows.map((r) => r.clientId);
    const junk = Array.from({ length: CLEANUP_BATCH + 1 }, () => mk('junk', age(2)));
    await db.insert(oauthClients).values([...rows, ...junk]);

    const { userId } = await signUp('dcr-cleanup');
    await db.insert(oauthConsents).values({ id: crypto.randomUUID(), clientId: consented, userId, scopes: ['read'], createdAt: now, updatedAt: now });
    await db.insert(oauthAccessTokens).values({ id: crypto.randomUUID(), token: crypto.randomUUID(), clientId: withToken, userId, scopes: ['read'], createdAt: now, expiresAt: new Date(now.getTime() + 3600_000) });

    await cleanup(now);
    expect(await stored(stale)).toBeUndefined();
    expect(await stored(unused)).toBeUndefined();
    expect(await stored(fresh)).toBeDefined();
    expect(await stored(consented)).toBeDefined();
    expect(await stored(withToken)).toBeDefined();
    expect(await stored(manual)).toBeDefined();
    expect(await db.select({ id: oauthClients.id }).from(oauthClients).where(inArray(oauthClients.clientId, junk.map((j) => j.clientId)))).toEqual([]);
  });
});
