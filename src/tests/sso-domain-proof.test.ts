import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const resolveTxt = vi.fn<(name: string) => Promise<string[][]>>();
vi.mock('node:dns/promises', async (orig) => ({ ...(await orig<typeof import('node:dns/promises')>()), resolveTxt: (name: string) => resolveTxt(name) }));

let rows: unknown[] = [];
vi.mock('@/lib/db', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'innerJoin', 'leftJoin', 'where', 'limit']) chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => void) => resolve(rows);
  return { db: chain };
});

const sso = await import('@/lib/sso');

describe('SSO domain proof (review finding #1)', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret');
    resolveTxt.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('requires workspace-specific DNS TXT proof for identities, enforcement, callbacks, and sessions', async () => {
    resolveTxt.mockRejectedValueOnce(Object.assign(new Error('nx'), { code: 'ENOTFOUND' }));
    expect(await sso.isDomainProven('acme.example', 'ws-a')).toBe(false);
    resolveTxt.mockResolvedValueOnce([[sso.domainVerificationValue('ws-b')]]);
    expect(await sso.isDomainProven('acme.example', 'ws-b')).toBe(true);
    resolveTxt.mockResolvedValueOnce([[sso.domainVerificationValue('ws-other')]]);
    expect(await sso.isDomainProven('evil.example', 'ws-c')).toBe(false);

    rows = [{ workspaceId: 'ws-d', domain: 'corp.example' }];
    resolveTxt.mockResolvedValue([]);
    await expect(sso.assertIdentityDomain({ providerId: 'sso-ws-d', userId: 'u1' }, vi.fn(async () => ({ email: 'victim@corp.example' })))).rejects.toMatchObject({ body: { code: 'SSO_DOMAIN_NOT_VERIFIED' } });
    expect(await sso.enforcedSsoForEmail('someone@corp.example')).toBeNull();
    await expect(sso.ssoCallbackContext('/sso/callback/:providerId', 'sso-ws-d', {})).rejects.toMatchObject({ body: { code: 'SSO_DOMAIN_NOT_VERIFIED' } });
    expect(await sso.ssoSessionAllowed('/sso/saml2/sp/acs/:providerId', 'sso-ws-d')).toBe(false);
    expect(await sso.ssoSessionAllowed('/sign-in/email', undefined)).toBe(true);

    rows = [{ workspaceId: 'ws-g', domain: 'corp4.example' }];
    resolveTxt.mockResolvedValue([[sso.domainVerificationValue('ws-g')]]);
    expect(await sso.ssoCallbackContext('/sso/callback/:providerId', 'sso-ws-g', {})).not.toBeNull();
    expect(await sso.ssoSessionAllowed('/sso/callback/:providerId', 'sso-ws-g')).toBe(true);
  });
});
