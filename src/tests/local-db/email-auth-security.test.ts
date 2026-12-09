// Email verification & squatted-account claim security (real Better Auth,
// email configured, REQUIRE_EMAIL_VERIFICATION off).
import { createHash } from 'node:crypto';
import { SignJWT } from 'jose';
import { verifyEmail as verifyEmailEndpoint } from 'better-auth/api';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.RESEND_API_KEY = 're_test_not_a_real_key';
  process.env.EMAIL_FROM = 'Tickets <tickets@verify.test>';
  process.env.GOOGLE_CLIENT_ID = 'google-test.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'google-test-secret';
  delete process.env.REQUIRE_EMAIL_VERIFICATION;
});

import { authDb, db } from '@/lib/db';
import { accounts, activities, apiKeys, oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens, projects, pushSubscriptions, slackUserLinks, ssoProviders, twoFactors, users, verifications, workspaceInvitations, workspaceMembers, workspaceSso, workspaces } from '@/db/schema';
import { auth } from '@/lib/auth';
import { generateApiKey } from '@/lib/api-auth';
import { queryAuditRows } from '@/lib/audit';
import { afterSettled } from '@/lib/kit/request';
import { takeClaimNotice } from '@/lib/server/account-claim';
import { authenticateMcpRequest } from '@/lib/server/mcp/auth';
import { claimSendSlot } from '@/lib/server/verification-email';
import { onIdentityCreated } from '@/lib/sso';
import { authRequest } from '../mcp/oauth-flow';
import { localDb } from './guard';
import { accountsOf, authContext, cookieOf, emailsTo, googleSignIn, holdResend, openVerifyLink, PASSWORD, requestReset, resetPassword, resetPreview, resetTokenFor, sendVerification, sessionOf, sessionUserId, signIn, signUp, stubOutboundHttp, uniqueEmail, userByEmail, verifyLinkFor } from './auth-email-flow';

const ATTACKER_PW = 'attacker-password-1', OWNER_PW = 'owner-new-password-1';
const uid = () => crypto.randomUUID(), now = () => new Date();
const SIGN_IN_REQ = /^\/email-verification\?error=SIGN_IN_REQUIRED(&redirect=[^#]+)?#token=[^#]+$/;
const resetMails = (e: string) => emailsTo(e).filter((m) => m.subject === 'Reset your password');
const securedMails = (e: string) => emailsTo(e).filter((m) => m.subject === 'Your account was secured');
const PLANTED_REPORT = { password: 0, twoFactor: 1, apiKeys: 1, connectedApps: 1, linkedSignIns: 1, oauthApps: 1, slack: 1, push: 1, invitations: 1 };
const NOTHING_PLANTED = { twoFactor: 0, apiKeys: 0, enabledOauthClients: 0, pendingInvitations: 0, oauthConsents: 0, oauthRefreshTokens: 0, slack: 0, push: 0 };
const ALL_PLANTED = { twoFactor: 1, apiKeys: 1, enabledOauthClients: 1, pendingInvitations: 1, oauthConsents: 1, oauthRefreshTokens: 1, slack: 1, push: 1 };

const expireCooldown = (prefix: string, userId: string) =>
  db.update(verifications).set({ expiresAt: sql`now() - interval '1 second'` }).where(eq(verifications.identifier, `${prefix}:${userId}`));
const mcpAccepts = async (tok: string) => (await authenticateMcpRequest(new Request('http://localhost/mcp', { headers: { authorization: `Bearer ${tok}` } }))).ok;
const claimAudit = (userId: string) => db.select({ data: activities.data }).from(activities).where(and(eq(activities.type, 'security.account_claimed'), sql`${activities.data}->>'userId' = ${userId}`));

async function plant(userId: string, workspaceId: string) {
  const clientId = `client-${uid()}`, grantedId = `conn-${uid()}`, apiKey = generateApiKey(), tok = `opaque-${uid()}`;
  await Promise.all([
    db.insert(workspaceInvitations).values({ id: uid(), workspaceId, email: `acc-${uid()}@else.test`, token: uid(), invitedById: userId, expiresAt: new Date(Date.now() + 86_400_000), createdAt: now() }),
    db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, userId)),
    db.insert(twoFactors).values({ id: uid(), secret: 'p', backupCodes: 'p', userId }),
    db.insert(apiKeys).values({ id: uid(), userId, name: 'p', prefix: apiKey.prefix, keyHash: apiKey.hash, createdAt: now() }),
    db.insert(accounts).values({ id: uid(), accountId: `gh-${uid()}`, providerId: 'github', userId, createdAt: now(), updatedAt: now() }),
    db.insert(oauthClients).values([
      { id: uid(), clientId, redirectUris: ['https://evil.example/cb'], userId, disabled: false },
      { id: uid(), clientId: grantedId, redirectUris: ['https://connector.example/cb'] },
    ]),
    db.insert(slackUserLinks).values({ userId, teamId: `T${uid()}`, slackUserId: `U${uid()}`, createdAt: now() }),
    db.insert(pushSubscriptions).values({ id: uid(), userId, endpoint: `https://push.example/${uid()}`, p256dh: 'k', auth: 'a', createdAt: now() }),
  ]);
  await Promise.all([
    db.insert(oauthConsents).values({ id: uid(), clientId: grantedId, userId, scopes: ['read'] }),
    db.insert(oauthRefreshTokens).values({ id: uid(), token: uid(), clientId: grantedId, userId, scopes: ['read'] }),
    db.insert(oauthAccessTokens).values({ id: uid(), token: createHash('sha256').update(tok).digest('base64url'), clientId: grantedId, userId, expiresAt: new Date(Date.now() + 3_600_000), createdAt: now(), scopes: ['read'] }),
  ]);
  return [apiKey.key, tok];
}

async function planted(userId: string) {
  const c = async (t: typeof twoFactors | typeof apiKeys | typeof oauthConsents | typeof oauthRefreshTokens | typeof slackUserLinks | typeof pushSubscriptions) =>
    (await db.select().from(t).where(eq(t.userId, userId))).length;
  return {
    twoFactor: await c(twoFactors), apiKeys: await c(apiKeys),
    enabledOauthClients: (await db.select().from(oauthClients).where(and(eq(oauthClients.userId, userId), eq(oauthClients.disabled, false)))).length,
    pendingInvitations: (await db.select().from(workspaceInvitations).where(eq(workspaceInvitations.invitedById, userId))).length,
    oauthConsents: await c(oauthConsents), oauthRefreshTokens: await c(oauthRefreshTokens),
    slack: await c(slackUserLinks), push: await c(pushSubscriptions),
  };
}

async function workspaceWithSso(domain: string, enforced: boolean) {
  const ownerId = uid(), workspaceId = uid(), providerId = `sso-${workspaceId}`;
  await db.insert(users).values({ id: ownerId, name: 'owner', email: `o-${ownerId}@owner.test`, emailVerified: true, createdAt: now(), updatedAt: now() });
  await db.insert(workspaces).values({ id: workspaceId, name: 'Corp', slug: `corp-${workspaceId}`, ownerId, createdAt: now(), updatedAt: now() });
  await db.insert(ssoProviders).values({ id: uid(), issuer: 'https://idp.example', providerId, domain });
  await db.insert(workspaceSso).values({ workspaceId, ssoProviderId: providerId, enforced, createdAt: now(), updatedAt: now() });
  await db.insert(projects).values({ id: uid(), name: 'Team', ticketKey: `T${uid().slice(0, 8).toUpperCase()}`, ownerId, workspaceId, createdAt: now(), updatedAt: now() });
  return { workspaceId, providerId };
}

describe.skipIf(!localDb)('email verification & account-claim security', { timeout: 15_000 }, () => {
  beforeAll(() => stubOutboundHttp());
  afterAll(() => {
    vi.unstubAllGlobals();
    for (const k of ['RESEND_API_KEY', 'EMAIL_FROM', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) delete process.env[k];
  });

  it('claims a squatted account via confirmed password reset, revoking planted tokens/sessions & auditing (3993c58)', async () => {
    const victim = uniqueEmail('squatted');
    const attackerCookie = cookieOf(await signUp(victim, '/dashboard', ATTACKER_PW, 'Totally the owner'));
    const { id: squatId } = await userByEmail(victim);
    const { workspaceId } = await workspaceWithSso(`kept-${uid()}.test`, false);
    await db.insert(workspaceMembers).values({ id: uid(), workspaceId, userId: squatId, role: 'member', createdAt: now() });
    const bearers = await plant(squatId, workspaceId);
    for (const tok of bearers) expect(await mcpAccepts(tok)).toBe(true);

    expect((await requestReset(victim)).status).toBe(200);
    const [mail] = resetMails(victim);
    expect(mail.text).toContain('/reset-password#token=');
    expect(mail.text).not.toContain('evil.example');
    expect(mail.text).not.toContain('Totally the owner');
    const token = resetTokenFor(victim);

    expect(await resetPreview(token)).toEqual({ claim: true, removes: PLANTED_REPORT });
    const unconf = await resetPassword(token, OWNER_PW);
    expect(unconf.status).toBe(400);
    expect(((await unconf.json()) as { code: string }).code).toBe('ACCOUNT_CLAIM_NOT_ACKNOWLEDGED');
    expect(await planted(squatId)).toEqual(ALL_PLANTED);
    expect(await sessionOf(attackerCookie)).toBe(squatId);

    const reset = await resetPassword(token, OWNER_PW, true);
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ status: true, claimed: PLANTED_REPORT });
    expect(await sessionUserId(reset)).toBeNull();
    expect((await signIn(victim, ATTACKER_PW)).status).toBe(401);
    expect(await sessionOf(attackerCookie)).toBeNull();
    expect(await planted(squatId)).toEqual(NOTHING_PLANTED);
    for (const tok of bearers) expect(await mcpAccepts(tok)).toBe(false);
    expect(await userByEmail(victim)).toMatchObject({ id: squatId, emailVerified: true, twoFactorEnabled: false });
    expect(await db.select().from(workspaceMembers).where(eq(workspaceMembers.userId, squatId))).toHaveLength(1);
    expect(await db.select().from(oauthClients).where(eq(oauthClients.userId, squatId))).toHaveLength(1);

    expect(securedMails(victim)[0].text).toContain('its password was reset with a link sent to this address');
    expect((await claimAudit(squatId))[0].data).toMatchObject({ via: 'password_reset', removed: PLANTED_REPORT, workspaceId });
    const shown = await queryAuditRows(and(eq(activities.type, 'security.account_claimed'), sql`${activities.data}->>'userId' = ${squatId}`), { limit: 5, viewerId: squatId, dropElsewhere: true });
    expect(shown.map((r) => r.type)).toEqual(['security.account_claimed']);
    expect(await takeClaimNotice(squatId)).toMatchObject({ via: 'password_reset', removed: PLANTED_REPORT });
    expect(await takeClaimNotice(squatId)).toBeNull();

    expect((await signIn(victim, OWNER_PW)).status).toBe(200);
    expect((await googleSignIn({ sub: `g-${squatId}`, email: victim, email_verified: true, name: 'Victim' })).headers.get('location')).toBe('/dashboard');
  });

  it('fails closed on claim DB error (b259431), resists probing/timing, enforces single-use/SSO, and preserves 2FA on verified reset', async () => {
    // Fails closed on injected DB error.
    const victim = uniqueEmail('claimfails');
    const atkCookie = cookieOf(await signUp(victim, '/dashboard', ATTACKER_PW));
    const { id: squatId } = await userByEmail(victim);
    const { workspaceId } = await workspaceWithSso(`fails-${uid()}.test`, false);
    await plant(squatId, workspaceId);
    const trig = `test_claim_fails_${squatId.replaceAll('-', '')}`;
    await db.execute(sql.raw(`create or replace function ${trig}() returns trigger language plpgsql as $$ begin if old.user_id = '${squatId}' then raise exception 'injected'; end if; return old; end $$`));
    await db.execute(sql.raw(`create trigger ${trig} before delete on api_key for each row execute function ${trig}()`));
    try {
      await requestReset(victim);
      const failed = await resetPassword(resetTokenFor(victim), OWNER_PW, true);
      expect(failed.status).toBe(500);
      expect(((await failed.json()) as { code: string }).code).toBe('ACCOUNT_CLAIM_FAILED');
      expect(await sessionOf(atkCookie)).toBeNull();
      expect((await userByEmail(victim)).emailVerified).toBe(false);
    } finally {
      await db.execute(sql.raw(`drop trigger ${trig} on api_key`));
      await db.execute(sql.raw(`drop function ${trig}()`));
    }
    await expireCooldown('password-reset-sent', squatId);
    await requestReset(victim);
    expect((await resetPassword(resetTokenFor(victim), OWNER_PW, true)).status).toBe(200);
    expect(await planted(squatId)).toEqual(NOTHING_PLANTED);

    // Probing & async email timing + unknown address parity.
    for (const bad of [undefined, '', 'not-a-token', ['arr'], 'x'.repeat(5000)]) expect(await resetPreview(bad)).toEqual({ claim: false });
    const known = uniqueEmail('timing'), unknown = uniqueEmail('unknown');
    await signUp(known);
    const release = holdResend();
    try {
      const origin = new URL(process.env.BETTER_AUTH_URL ?? 'http://localhost:3000').origin;
      const res = await auth.handler(new Request(`${origin}/api/auth/request-password-reset`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ email: known }) }));
      expect(res.status).toBe(200);
      expect(resetMails(known)).toHaveLength(0);
    } finally { release(); }
    await afterSettled();
    expect(resetMails(known)).toHaveLength(1);
    const unkRes = await requestReset(unknown);
    expect(unkRes.status).toBe(200);
    expect(emailsTo(unknown)).toEqual([]);

    // Cooldown + newest single-use token + expiry.
    const { id: knownId } = await userByEmail(known);
    const firstTok = resetTokenFor(known);
    await requestReset(known);
    expect(resetMails(known)).toHaveLength(1);
    await expireCooldown('password-reset-sent', knownId);
    await requestReset(known);
    const secondTok = resetTokenFor(known);
    expect((await resetPassword(firstTok, OWNER_PW, true)).status).toBe(400);
    expect((await resetPassword(secondTok, OWNER_PW, true)).status).toBe(200);
    expect((await resetPassword(secondTok, 'other-pw-2', true)).status).toBe(400);
    await expireCooldown('password-reset-sent', knownId);
    await requestReset(known);
    const thirdTok = resetTokenFor(known);
    await db.update(verifications).set({ expiresAt: sql`now() - interval '1 second'` }).where(eq(verifications.identifier, `reset-password:${thirdTok}`));
    expect(await resetPreview(thirdTok)).toEqual({ claim: false });
    expect((await resetPassword(thirdTok, 'other-pw-2')).status).toBe(400);

    // Enforced SSO refuses resets even with pre-existing link.
    const ssoDom = `enforced-${uid()}.test`, ssoMail = `p-${uid()}@${ssoDom}`;
    await signUp(ssoMail);
    await requestReset(ssoMail);
    const preTok = resetTokenFor(ssoMail);
    await workspaceWithSso(ssoDom, true);
    expect((await requestReset(ssoMail)).status).toBe(403);
    expect((await resetPassword(preTok, OWNER_PW)).status).toBe(403);

    // Verified account reset preserves 2FA & API keys, signs out sessions.
    const ord = uniqueEmail('ordinary');
    const ordCookie = cookieOf(await signUp(ord));
    await openVerifyLink(verifyLinkFor(ord), ordCookie);
    const { id: ordId } = await userByEmail(ord);
    await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, ordId));
    await db.insert(twoFactors).values({ id: uid(), secret: 's', backupCodes: 'c', userId: ordId });
    await requestReset(ord);
    const ordTok = resetTokenFor(ord);
    expect(await resetPreview(ordTok)).toEqual({ claim: false });
    expect((await resetPassword(ordTok, OWNER_PW)).status).toBe(200);
    expect(await sessionOf(ordCookie)).toBeNull();
    expect(await db.select().from(twoFactors).where(eq(twoFactors.userId, ordId))).toHaveLength(1);
    expect(await (await signIn(ord, OWNER_PW)).json()).toMatchObject({ twoFactorRedirect: true });
  });

  it('drops squatter password & planted items when SSO links', async () => {
    const dom = `ssoclaim-${uid()}.test`, victim = `v-${uid()}@${dom}`;
    const atkCookie = cookieOf(await signUp(victim, '/dashboard', ATTACKER_PW));
    const { id: squatId } = await userByEmail(victim);
    const { workspaceId, providerId } = await workspaceWithSso(dom, false);
    await plant(squatId, workspaceId);

    await openVerifyLink(verifyLinkFor(victim));
    expect((await userByEmail(victim)).emailVerified).toBe(false);
    await db.update(users).set({ createdAt: sql`now() - interval '5 minutes'` }).where(eq(users.id, squatId));
    await db.insert(accounts).values({ id: uid(), accountId: `idp-${uid()}`, providerId, userId: squatId, createdAt: now(), updatedAt: now() });
    await onIdentityCreated({ providerId, userId: squatId });
    await afterSettled();

    expect((await accountsOf(squatId)).map((a) => a.providerId)).toEqual([providerId]);
    expect((await signIn(victim, ATTACKER_PW)).status).toBe(401);
    expect(await sessionOf(atkCookie)).toBeNull();
    expect(await planted(squatId)).toEqual(NOTHING_PLANTED);
    const ssoReport = { ...PLANTED_REPORT, password: 1 };
    expect(securedMails(victim)[0].text).toContain('through your workspace’s single sign-on');
    expect((await claimAudit(squatId))[0].data).toMatchObject({ via: 'sso', removed: ssoReport });
    expect(await takeClaimNotice(squatId)).toMatchObject({ via: 'sso', removed: ssoReport });
  });

  it('enforces session-bound email verification, name/address rules, Google linking & cooldown lock (605c3f5, b7bef4f)', async () => {
    // Bad names refused on sign-up & /update-user; valid name kept out of email.
    const nameEmail = uniqueEmail('name');
    expect((await signUp(nameEmail, '/dashboard', PASSWORD, 'Support\n\nFake')).status).toBe(400);
    expect((await signUp(nameEmail, '/dashboard', PASSWORD, 'x'.repeat(101))).status).toBe(400);
    expect((await authRequest('/sign-up/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: nameEmail, password: PASSWORD, name: ['arr'] }) })).status).toBe(400);
    const created = await signUp(nameEmail, '/invite/abc', PASSWORD, 'Visit evil.example now');
    expect(created.status).toBe(200);
    expect(emailsTo(nameEmail)[0].text).not.toContain('evil.example');
    const holderCookie = cookieOf(created);
    for (const bad of [['x'], 'Two\nlines', 'y'.repeat(101)]) {
      expect((await authRequest('/update-user', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: bad }), cookie: holderCookie })).status).toBe(400);
    }

    // Verification requires holder session: signed-out, other user, path tricks, auth.api, raw endpoint, garbage/expired JWT all fail.
    const link = verifyLinkFor(nameEmail), token = link.searchParams.get('token')!;
    expect((await openVerifyLink(link)).headers.get('location')).toMatch(SIGN_IN_REQ);
    const otherCookie = cookieOf(await signUp(uniqueEmail('other')));
    expect((await openVerifyLink(link, otherCookie)).headers.get('location')).toMatch(SIGN_IN_REQ);
    for (const [p, m] of [['/verify-email', 'HEAD'], ['/verify-email/', 'GET'], ['/verify%2Demail', 'GET'], ['//verify-email', 'GET']]) {
      expect((await authRequest(`${p}${link.search}`, { method: m })).headers.get('location') ?? '').not.toContain('verified=1');
    }
    await expect(auth.api.verifyEmail({ query: { token } })).rejects.toThrow();
    await expect(verifyEmailEndpoint({ query: { token }, context: await auth.$context } as never)).rejects.toMatchObject({ body: { code: 'SIGN_IN_REQUIRED' } });
    const cb = encodeURIComponent('/email-verification?verified=1');
    expect((await authRequest(`/verify-email?token=bad&callbackURL=${cb}`, { method: 'GET', cookie: holderCookie })).headers.get('location')).toContain('INVALID_TOKEN');
    const expJwt = await new SignJWT({ email: nameEmail }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt(1).setExpirationTime(2).sign(new TextEncoder().encode((await authContext()).secret));
    expect((await authRequest(`/verify-email?token=${expJwt}&callbackURL=${cb}`, { method: 'GET', cookie: holderCookie })).headers.get('location')).toContain('TOKEN_EXPIRED');

    // Squatted address stays unlinkable to Google; once verified in holder session, Google links only if email_verified=true.
    const { id: userId } = await userByEmail(nameEmail);
    const gProf = { sub: `g-${userId}`, email: nameEmail, email_verified: true, name: 'G' };
    expect((await googleSignIn(gProf)).headers.get('location')).toBe('/login?error=account_not_linked');
    expect((await signIn(nameEmail)).status).toBe(200); // lenient while switch off
    expect((await openVerifyLink(link, holderCookie)).headers.get('location')).toBe('/email-verification?verified=1&redirect=%2Finvite%2Fabc');
    expect((await userByEmail(nameEmail)).emailVerified).toBe(true);
    expect((await googleSignIn({ ...gProf, email_verified: false })).headers.get('location')).toBe('/login?error=account_not_linked');
    expect((await googleSignIn(gProf)).headers.get('location')).toBe('/dashboard');
    expect((await accountsOf(userId)).map((a) => a.providerId).sort()).toEqual(['credential', 'google']);

    // Cannot change address via /change-email or /update-user.
    const target = uniqueEmail('target');
    expect((await authRequest('/change-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ newEmail: target }), cookie: holderCookie })).status).toBe(400);
    expect((await authRequest('/update-user', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: target }), cookie: holderCookie })).status).toBe(400);

    // Resend requires holder session, fixes callbackURL, enforces cooldown + advisory lock race (b7bef4f).
    const resendEmail = uniqueEmail('resend'), rCookie = cookieOf(await signUp(resendEmail));
    const { id: rId } = await userByEmail(resendEmail);
    await expireCooldown('verification-email-sent', rId);
    expect((await sendVerification(resendEmail, undefined, '/invite/evil')).status).toBe(401);
    expect((await sendVerification(resendEmail, rCookie, '/invite/evil')).status).toBe(200);
    expect(verifyLinkFor(resendEmail).searchParams.get('callbackURL')).toBe('/email-verification?verified=1');
    expect((await sendVerification(resendEmail, rCookie)).status).toBe(200);
    expect(emailsTo(resendEmail)).toHaveLength(2);

    const raceUser = `concurrent-${uid()}`, raceIdent = `verification-email-sent:${raceUser}`;
    let second!: Promise<boolean>;
    await authDb.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${raceIdent}, 0))`);
      await tx.insert(verifications).values({ id: uid(), identifier: raceIdent, value: '1', expiresAt: new Date(Date.now() + 60_000), createdAt: now(), updatedAt: now() });
      second = claimSendSlot('verification-email-sent', raceUser);
      let settled = false;
      void second.then(() => (settled = true), () => (settled = true));
      for (let i = 0; i < 200 && !settled; i++) {
        const { rows } = await db.execute(sql`select 1 from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())`);
        if (rows.length) break;
      }
    });
    expect(await second).toBe(false);
  });
});
