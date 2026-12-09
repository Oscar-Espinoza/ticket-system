// REQUIRE_EMAIL_VERIFICATION=true (email configured): blocks unverified sign-in,
// verifies via password+token, and emails fresh link on valid password.
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.RESEND_API_KEY = 're_test_not_a_real_key';
  process.env.EMAIL_FROM = 'Tickets <tickets@verify.test>';
  process.env.REQUIRE_EMAIL_VERIFICATION = 'true';
});

import { db } from '@/lib/db';
import { verifications } from '@/db/schema';
import { VERIFICATION_TOKEN_HEADER } from '@/lib/auth-rules';
import { authRequest } from '../mcp/oauth-flow';
import { localDb } from './guard';
import { cookieOf, emailsTo, openVerifyLink, PASSWORD, sessionUserId, signIn, signUp, stubOutboundHttp, uniqueEmail, userByEmail, verifyLinkFor } from './auth-email-flow';

describe.skipIf(!localDb)('REQUIRE_EMAIL_VERIFICATION=true (email configured)', () => {
  beforeAll(() => stubOutboundHttp());
  afterAll(() => {
    vi.unstubAllGlobals();
    for (const k of ['RESEND_API_KEY', 'EMAIL_FROM', 'REQUIRE_EMAIL_VERIFICATION']) delete process.env[k];
  });

  it('refuses unverified password sign-in, resends on right password, and verifies via password + token', async () => {
    const email = uniqueEmail('required'), other = uniqueEmail('req-other');
    const signedUp = await signUp(email);
    expect(signedUp.status).toBe(200);
    expect(await sessionUserId(signedUp)).toBeNull();
    const link = verifyLinkFor(email), token = link.searchParams.get('token')!;

    // Refuses unverified sign-in, signed-out link, wrong password, or token for another user.
    const refused = await signIn(email);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { code: string }).code).toBe('EMAIL_NOT_VERIFIED');
    expect((await openVerifyLink(link)).headers.get('location')).toMatch(/error=SIGN_IN_REQUIRED/);
    expect((await signIn(email, 'wrong-password-123', { [VERIFICATION_TOKEN_HEADER]: token })).status).toBe(401);
    await signUp(other);
    expect((await signIn(other, undefined, { [VERIFICATION_TOKEN_HEADER]: token })).status).toBe(403);

    // Fresh link emailed on right password after cooldown, ignoring caller callbackURL.
    const { id } = await userByEmail(email);
    await db.update(verifications).set({ expiresAt: sql`now() - interval '1 second'` }).where(eq(verifications.identifier, `verification-email-sent:${id}`));
    expect((await signIn(email, 'wrong-password-123')).status).toBe(401);
    expect(emailsTo(email)).toHaveLength(1);
    const resend = await authRequest('/sign-in/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, callbackURL: '/invite/evil' }) });
    expect(resend.status).toBe(403);
    expect(emailsTo(email)).toHaveLength(2);
    expect(verifyLinkFor(email).searchParams.get('callbackURL')).toBe('/email-verification?verified=1');

    // Password + token grants session, then link verifies and unlocks normal sign-in.
    const landing = await signIn(email, undefined, { [VERIFICATION_TOKEN_HEADER]: token });
    expect(landing.status).toBe(200);
    await openVerifyLink(link, cookieOf(landing));
    expect((await userByEmail(email)).emailVerified).toBe(true);
    expect((await signIn(email)).status).toBe(200);
  });
});
