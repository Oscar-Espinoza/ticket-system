// Without email configured, verification/reset stay off and never block sign-in.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  process.env.REQUIRE_EMAIL_VERIFICATION = 'true';
});

import { localDb } from './guard';
import { cookieOf, requestReset, sendVerification, sent, sessionUserId, signIn, signUp, stubOutboundHttp, uniqueEmail, userByEmail } from './auth-email-flow';

describe.skipIf(!localDb)('email verification without email configured', () => {
  beforeAll(() => stubOutboundHttp());
  afterAll(() => { vi.unstubAllGlobals(); delete process.env.REQUIRE_EMAIL_VERIFICATION; });

  it('sends nothing, offers no resend/reset, and never blocks sign-in', async () => {
    const email = uniqueEmail('no-email');
    const signedUp = await signUp(email);
    expect(signedUp.status).toBe(200);
    const { id } = await userByEmail(email);
    expect(await sessionUserId(signedUp)).toBe(id);

    expect(((await (await sendVerification(email, cookieOf(signedUp))).json()) as { code: string }).code).toBe('VERIFICATION_EMAIL_NOT_ENABLED');
    expect(((await (await requestReset(email)).json()) as { code: string }).code).toBe('RESET_PASSWORD_DISABLED');
    expect((await signIn(email)).status).toBe(200);
    expect((await userByEmail(email)).emailVerified).toBe(false);
    expect(sent).toEqual([]);
  });
});
