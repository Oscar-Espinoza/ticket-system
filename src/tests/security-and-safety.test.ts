// Consolidated mock-free security & safety unit tests: SSRF/URL guard,
// database-safety guard, OAuth provider/URL XSS checks, rate-limiter LRU
// eviction, and self-host cron/driver resilience.
import { spawnSync } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createNetServer, type AddressInfo, type Socket } from 'node:net';
import { betterAuth } from 'better-auth';
import { callbackOAuth } from 'better-auth/api';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { googleSignInEnabled, socialProviderOptions } from '@/lib/auth-providers';
import { runDailyJobs } from '@/lib/cron';
import { resolveDriver } from '@/lib/db-driver';
import { checkOutgoingUrl, guardedRequest, isDeliverableUrl, isPrivateAddress, parseIPv6 } from '@/lib/integrations/url-guard';
import { authorizedAppView, invalidClientUri, oauthAppView } from '@/lib/oauth-model';
import { scheduleDaily } from '@/lib/selfhost/boot';
import { TokenBucketLimiter } from '@/lib/server/rate-limit';
import { isNonSsoSignIn } from '@/lib/sso';
import { normalizeGitlabUrl } from '@/lib/vcs/gitlab';
import { assertTestDatabaseIsLocal, drizzleDatabaseUrl, isLocalDatabase, migrationTargetAllowed } from './local-db/guard';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SSRF & outgoing URL guard', () => {
  it('parses IPv6 and classifies private vs public addresses (mapped IPv6, NAT64, 6to4, Teredo)', () => {
    expect(parseIPv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6('::ffff:127.0.0.1')).toEqual([0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]);
    expect(parseIPv6('fe80::1%eth0')).toEqual([0xfe80, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6('not-an-ip')).toBeNull();

    for (const ip of [
      '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a00:1', '::ffff:a9fe:a9fe',
      '0:0:0:0:0:ffff:7f00:0001', '::FFFF:7F00:1', '::7f00:1', '::127.0.0.1',
      '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:4136:e378:8000:63bf:3fff:fdd2',
      '::', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fe80::1%eth0', 'fec0::1',
      'ff02::1', '2001:db8::1', '127.0.0.1', '10.1.2.3', '169.254.169.254',
      '172.16.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '255.255.255.255', 'example.com',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '::ffff:808:808', '2606:4700:4700::1111', '2002:808:808::1']) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it('rejects private/non-https URLs in production, enforces GitLab opt-in, deadlines, no-redirect & body cap', async () => {
    // Deadline against header-trickling receiver (Sol review #6).
    const sockets: Socket[] = [];
    const trickle = createNetServer((socket) => {
      sockets.push(socket);
      socket.write('HTTP/1.1 200 OK\r\n');
      const drip = setInterval(() => socket.write('X-Drip: 1\r\n'), 40);
      socket.on('close', () => clearInterval(drip));
    });
    await new Promise<void>((r) => trickle.listen(0, '127.0.0.1', r));
    const started = Date.now();
    await expect(guardedRequest(`http://127.0.0.1:${(trickle.address() as AddressInfo).port}/`, { timeoutMs: 150 })).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(Date.now() - started).toBeLessThan(1500);
    sockets.forEach((s) => s.destroy());
    await new Promise<void>((r) => trickle.close(() => r()));

    // Redirect & body cap.
    const httpSrv = createHttpServer((req, res) => {
      if (req.url === '/redirect') res.writeHead(302, { Location: 'http://169.254.169.254/' }).end();
      else res.writeHead(200).end('x'.repeat(5000));
    });
    await new Promise<void>((r) => httpSrv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(httpSrv.address() as AddressInfo).port}`;
    expect((await guardedRequest(`${base}/redirect`, { timeoutMs: 2000 })).status).toBe(302);
    await expect(guardedRequest(`${base}/big`, { timeoutMs: 2000, maxBytes: 100 })).rejects.toThrow('too large');
    expect((await guardedRequest(`${base}/big`, { timeoutMs: 2000, maxBytes: 10_000 })).body.length).toBe(5000);
    await new Promise<void>((r) => httpSrv.close(() => r()));

    // Production SSRF + GitLab (Sol review #1).
    vi.stubEnv('NODE_ENV', 'production');
    for (const url of [
      'https://[::ffff:127.0.0.1]/', 'https://[::ffff:10.0.0.1]/', 'https://[::ffff:169.254.169.254]/',
      'https://[::7f00:1]/', 'https://[64:ff9b::a9fe:a9fe]/', 'https://127.0.0.1/',
      'https://2130706433/', 'https://0x7f.1/', 'https://localhost/', 'http://example.com/', 'https://user:pw@example.com/',
    ]) {
      expect(checkOutgoingUrl(url).ok, url).toBe(false);
      expect(await isDeliverableUrl(url), url).toBe(false);
    }
    expect(checkOutgoingUrl('https://[2606:4700:4700::1111]/hook').ok).toBe(true);
    expect(await isDeliverableUrl('https://8.8.8.8/hook')).toBe(true);

    for (const url of ['https://[::ffff:127.0.0.1]:8443/', 'https://[::ffff:a9fe:a9fe]/', 'https://10.0.0.5/']) {
      await expect(guardedRequest(url, { timeoutMs: 1000 })).rejects.toThrow(/Refused/);
      expect(normalizeGitlabUrl(url)).toBeNull();
    }
    expect(normalizeGitlabUrl('https://gitlab.example.com')).toBe('https://gitlab.example.com');
    vi.stubEnv('ALLOW_PRIVATE_OUTGOING_URLS', 'true');
    expect(normalizeGitlabUrl('http://10.0.0.5')).toBe('http://10.0.0.5');
  });
});

describe('database safety guard & driver selection', () => {
  const LOCAL = 'postgres://postgres:postgres@localhost:5433/main';
  const HOSTED = 'postgresql://u:p@ep-fake.example.invalid/neondb?sslmode=require';

  it('refuses non-local DATABASE_URL in tests, drizzle-kit push, and LOCAL_DB_TESTS=1', async () => {
    expect(() => assertTestDatabaseIsLocal({ DATABASE_URL: LOCAL })).not.toThrow();
    expect(() => assertTestDatabaseIsLocal({})).not.toThrow();
    expect(() => assertTestDatabaseIsLocal({ DATABASE_URL: HOSTED })).toThrow(/DATABASE_URL=postgres:\/\/postgres:postgres@localhost/);

    expect(isLocalDatabase({ DATABASE_URL: LOCAL })).toBe(true);
    expect(isLocalDatabase({ DATABASE_URL: 'postgres://p:p@db.localtest.me:5432/main', NEON_PROXY_HOST: 'localhost:4444' })).toBe(true);
    for (const env of [
      { DATABASE_URL: 'postgres://u:p@localhost/main?host=prod.example.com' },
      { DATABASE_URL: 'postgres://u:p@localhost/main?host=/var/run/postgresql' },
      { DATABASE_URL: HOSTED },
      { DATABASE_URL: 'postgres://u:p@db.localtest.me:5432/main' },
      { DATABASE_URL: 'postgres://u:p@db.localtest.me:5432/main', NEON_PROXY_HOST: 'localhost:4444', DATABASE_DRIVER: 'pg' },
    ]) {
      expect(isLocalDatabase(env)).toBe(false);
    }

    expect(drizzleDatabaseUrl({ DATABASE_URL: LOCAL }, {}, 'push')).toBe(LOCAL);
    for (const cmd of ['push', 'migrate', 'studio', 'pull']) {
      expect(() => drizzleDatabaseUrl({ DATABASE_URL: HOSTED }, {}, cmd)).toThrow(/DRIZZLE_ALLOW_REMOTE=1/);
    }
    expect(drizzleDatabaseUrl({ DATABASE_URL: HOSTED }, {}, 'generate')).toBeUndefined();
    expect(() => drizzleDatabaseUrl({ DATABASE_URL: HOSTED, DRIZZLE_ALLOW_REMOTE: '1' }, {}, 'push')).toThrow(/refused/);
    expect(drizzleDatabaseUrl({ DATABASE_URL: HOSTED, DRIZZLE_ALLOW_REMOTE: '1' }, { DRIZZLE_ALLOW_REMOTE: '1' }, 'push')).toBe(HOSTED);

    const push = spawnSync('node_modules/.bin/drizzle-kit', ['push'], {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: HOSTED, DRIZZLE_ALLOW_REMOTE: '', LOCAL_DB_TESTS: '' },
      timeout: 30_000,
    });
    expect(push.status).not.toBe(0);
    expect(push.stdout + push.stderr).toMatch(/refused: DATABASE_URL does not point at this machine/);

    // scripts/migrate.mjs (a5cad2a): hosted only in a Vercel build or with the shell opt-in, never from an env file.
    expect(migrationTargetAllowed({ DATABASE_URL: LOCAL }, {})).toBe(true);
    expect(migrationTargetAllowed({ DATABASE_URL: HOSTED }, {})).toBe(false);
    expect(migrationTargetAllowed({ DATABASE_URL: HOSTED, DRIZZLE_ALLOW_REMOTE: '1', VERCEL: '1' }, {})).toBe(false);
    expect(migrationTargetAllowed({ DATABASE_URL: HOSTED }, { VERCEL: '1' })).toBe(true);
    expect(migrationTargetAllowed({ DATABASE_URL: HOSTED }, { DRIZZLE_ALLOW_REMOTE: '1' })).toBe(true);
    const migrate = spawnSync('node', ['scripts/migrate.mjs'], {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: HOSTED, DRIZZLE_ALLOW_REMOTE: '', VERCEL: '', LOCAL_DB_TESTS: '' },
      timeout: 30_000,
    });
    expect(migrate.status).toBe(1);
    expect(migrate.stderr).toMatch(/db:migrate refused: DATABASE_URL does not point at this machine/);

    vi.stubEnv('LOCAL_DB_TESTS', '1');
    vi.stubEnv('DATABASE_URL', HOSTED);
    vi.resetModules();
    await expect(import('./local-db/guard')).rejects.toThrow(/would skip/);
    vi.stubEnv('DATABASE_URL', LOCAL);
    vi.resetModules();
    expect((await import('./local-db/guard')).localDb).toBe(true);
  });

  it('selects neon vs pg driver accurately', () => {
    expect(resolveDriver({ DATABASE_URL: 'postgresql://u:p@ep-x.aws.neon.tech/db' })).toBe('neon');
    expect(resolveDriver({ DATABASE_URL: 'postgres://u:p@db.localtest.me:5432/db', NEON_PROXY_HOST: 'localhost:4444' })).toBe('neon');
    expect(resolveDriver({ DATABASE_URL: 'postgres://u:p@postgres:5432/tickets' })).toBe('pg');
    expect(resolveDriver({ DATABASE_DRIVER: 'pg', DATABASE_URL: 'postgresql://u:p@ep-x.neon.tech/db' })).toBe('pg');
    expect(() => resolveDriver({ DATABASE_DRIVER: 'mysql' })).toThrow('DATABASE_DRIVER');
  });
});

describe('OAuth providers, client URLs XSS & rate-limiter LRU', () => {
  it('configures Google OAuth with minimal scopes and marks OAuth callbacks as non-SSO', async () => {
    const gh = { GITHUB_CLIENT_ID: 'gh-id', GITHUB_CLIENT_SECRET: 'gh-secret' };
    const gg = { GOOGLE_CLIENT_ID: 'g-id.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'g-secret' };
    expect(socialProviderOptions(gh)).not.toHaveProperty('google');
    expect(googleSignInEnabled(gh)).toBe(false);
    expect(googleSignInEnabled({ ...gh, ...gg })).toBe(true);

    const makeAuth = (env: Record<string, string>) =>
      betterAuth({
        baseURL: 'https://tickets.example.com',
        secret: 'test-secret-test-secret-test-secret-123',
        database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
        socialProviders: socialProviderOptions(env),
      });
    const res = await makeAuth({ ...gh, ...gg }).api.signInSocial({ body: { provider: 'google', callbackURL: '/dashboard' } });
    const url = new URL(res.url!);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(new Set(url.searchParams.get('scope')!.split(' '))).toEqual(new Set(['openid', 'email', 'profile']));
    expect(url.searchParams.get('access_type')).toBeNull();
    await expect(makeAuth(gh).api.signInSocial({ body: { provider: 'google', callbackURL: '/dashboard' } })).rejects.toThrow();

    expect(isNonSsoSignIn(callbackOAuth.path)).toBe(true);
    expect(isNonSsoSignIn('/sign-in/social')).toBe(true);
  });

  it('rejects XSS/non-https OAuth client URIs and strips unsafe stored URLs', () => {
    const xss = ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'JaVaScRiPt:alert(1)'];
    expect(invalidClientUri({ client_uri: 'https://claude.ai', logo_uri: null })).toBeNull();
    for (const v of [...xss, 'http://example.com', '/relative', 'https://user:pw@example.com']) {
      expect(invalidClientUri({ client_uri: 'https://ok.example', tos_uri: v }), v).toBe('tos_uri');
    }
    const base = { clientId: 'c', name: 'Evil', redirectUris: [], isPublic: true, createdAt: null };
    for (const uri of xss) {
      expect(authorizedAppView({ ...base, id: '1', scopes: [], grantedAt: null, uri, icon: uri })).toMatchObject({ uri: null, icon: null });
      expect(oauthAppView({ ...base, uri, icon: uri }).uri).toBeNull();
    }
    expect(authorizedAppView({ ...base, id: '1', scopes: [], grantedAt: null, uri: 'https://claude.ai', icon: null }).uri).toBe('https://claude.ai/');
  });

  it('evicts the least recently used key in TokenBucketLimiter (dbecd50)', () => {
    const limiter = new TokenBucketLimiter(1, 60_000, 2);
    expect(limiter.take('a', 0)).toEqual({ ok: true });
    expect(limiter.take('b', 1)).toEqual({ ok: true });
    expect(limiter.take('a', 2).ok).toBe(false);
    expect(limiter.take('c', 3)).toEqual({ ok: true });
    expect(limiter.take('a', 4).ok).toBe(false);
    expect(limiter.take('b', 5)).toEqual({ ok: true });
  });
});

describe('self-host cron resilience (Astra review regressions)', () => {
  it('keeps firing daily after hung/failed runs and skips overlapping timed-out jobs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-04T07:00:00Z'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const runs: string[] = [];
    let call = 0;
    const stop = scheduleDaily(8, () => {
      runs.push(new Date().toISOString());
      call++;
      if (call === 1) return new Promise(() => undefined);
      if (call === 2) return Promise.reject(new Error('boom'));
      return Promise.resolve();
    });
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    stop();
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    expect(runs).toEqual(['2026-11-04T08:00:00.000Z', '2026-11-05T08:00:00.000Z', '2026-11-06T08:00:00.000Z']);

    vi.useRealTimers();
    const res = await runDailyJobs(new Date(), {
      stuck: () => new Promise(() => undefined),
      broken: async () => { throw new Error('nope'); },
      fine: async () => 'ok',
    }, 30);
    expect(res).toEqual({ stuck: 'error: stuck still running after 30 ms', broken: 'error: nope', fine: 'ok' });

    let release!: () => void;
    let starts = 0;
    const jobs = { slow: () => { starts++; return new Promise<string>((r) => (release = () => r('done'))); } };
    expect(await runDailyJobs(new Date(), jobs, 15)).toEqual({ slow: 'error: slow still running after 15 ms' });
    expect(await runDailyJobs(new Date(), jobs, 15)).toEqual({ slow: 'skipped: previous run still in progress' });
    expect(starts).toBe(1);
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(await runDailyJobs(new Date(), { slow: async () => 'again' }, 15)).toEqual({ slow: 'again' });
  });
});
