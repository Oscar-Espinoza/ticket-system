// Helpers for email-verification & account-claim suites driving real Better Auth.
import { eq } from 'drizzle-orm';
import { vi } from 'vitest';

import { auth } from '@/lib/auth';
import { ACCOUNT_CLAIM_ACK_FIELD } from '@/lib/account-claim';
import { db } from '@/lib/db';
import { accounts, sessions, users } from '@/db/schema';
import { POST as previewEndpoint } from '../../routes/api/password-reset/preview/+server';
import { authRequest } from '../mcp/oauth-flow';

export interface SentEmail { from: string; to: string[]; subject: string; text: string; }
export const sent: SentEmail[] = [];
export const google = { profile: { sub: 'google-sub', email: 'someone@example.test', email_verified: true, name: 'Someone' } as Record<string, unknown> };
export const PASSWORD = 'correct-horse-battery-staple';

const unsignedJwt = (claims: Record<string, unknown>) =>
  [{ alg: 'none', typ: 'JWT' }, { iss: 'https://accounts.google.com', aud: 'test', iat: 1, exp: 9999999999, ...claims }]
    .map((p) => Buffer.from(JSON.stringify(p)).toString('base64url')).join('.') + '.';

let resendGate: Promise<void> | null = null;
export function holdResend(): () => void {
  let release!: () => void;
  resendGate = new Promise((r) => (release = r));
  return () => { resendGate = null; release(); };
}

export function stubOutboundHttp() {
  const realFetch = globalThis.fetch, proxyHost = process.env.NEON_PROXY_HOST;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (proxyHost && new URL(url).host === proxyHost) return realFetch(input, init);
    if (url === 'https://api.resend.com/emails') {
      if (resendGate) await resendGate;
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ id: `email-${sent.length}` });
    }
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return Response.json({ access_token: 'ya29.test', token_type: 'Bearer', expires_in: 3600, scope: 'openid email profile', id_token: unsignedJwt(google.profile) });
    }
    throw new Error(`unexpected outbound request in a test: ${url}`);
  });
}

export const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
export const uniqueEmail = (label: string) => `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@verify.test`;
const jsonPost = (path: string, body: unknown, opts: { cookie?: string; headers?: Record<string, string> } = {}) =>
  authRequest(path, { method: 'POST', headers: { 'content-type': 'application/json', ...opts.headers }, body: JSON.stringify(body), cookie: opts.cookie });

export const signUp = (email: string, callbackURL = '/dashboard', password = PASSWORD, name = email.split('@')[0]) =>
  jsonPost('/sign-up/email', { email, password, name, callbackURL });
export const signIn = (email: string, password = PASSWORD, headers: Record<string, string> = {}) =>
  jsonPost('/sign-in/email', { email, password }, { headers });
export const sendVerification = (email: string, cookie?: string, callbackURL = '/dashboard') =>
  jsonPost('/send-verification-email', { email, callbackURL }, { cookie });
export const requestReset = (email: string) =>
  jsonPost('/request-password-reset', { email, redirectTo: 'https://evil.example/steal' });
export const resetPassword = (token: string, newPassword: string, acknowledge = false) =>
  jsonPost('/reset-password', { token, newPassword, ...(acknowledge ? { [ACCOUNT_CLAIM_ACK_FIELD]: true } : {}) });

export async function sessionOf(cookie: string): Promise<string | null> {
  const body = (await (await authRequest('/get-session?disableCookieCache=true', { method: 'GET', cookie })).json()) as { user?: { id: string } } | null;
  return body?.user?.id ?? null;
}

export async function resetPreview(token: unknown) {
  const request = new Request('http://localhost:3000/api/password-reset/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
  return (await previewEndpoint({ request } as Parameters<typeof previewEndpoint>[0])).json();
}

export const emailsTo = (email: string) => sent.filter((m) => m.to.includes(email));
export function resetTokenFor(email: string): string {
  const mail = emailsTo(email).filter((m) => m.subject === 'Reset your password').at(-1);
  const m = mail && /(https?:\/\/\S+)\/reset-password#token=(\S+)/.exec(mail.text);
  if (!m) throw new Error(`no reset link for ${email}`);
  return decodeURIComponent(m[2]);
}
export function verifyLinkFor(email: string): URL {
  const mail = emailsTo(email).filter((m) => m.subject === 'Verify your email address').at(-1);
  const m = mail && /https?:\/\/\S+\/api\/auth\/verify-email\?\S+/.exec(mail.text);
  if (!m) throw new Error(`no verify link for ${email}`);
  return new URL(m[0]);
}
export const openVerifyLink = (link: URL, cookie?: string) => authRequest(`/verify-email${link.search}`, { method: 'GET', cookie });
export const userByEmail = async (email: string) => (await db.select().from(users).where(eq(users.email, email)))[0];
export const accountsOf = (userId: string) => db.select().from(accounts).where(eq(accounts.userId, userId));

export async function sessionUserId(res: Response): Promise<string | null> {
  const c = res.headers.getSetCookie().find((x) => x.startsWith('better-auth.session_token='));
  if (!c) return null;
  const token = decodeURIComponent(c.split(';')[0].split('=')[1]).split('.')[0];
  return (await db.select({ userId: sessions.userId }).from(sessions).where(eq(sessions.token, token)))[0]?.userId ?? null;
}

export async function googleSignIn(profile: Record<string, unknown>) {
  google.profile = profile;
  const start = await jsonPost('/sign-in/social', { provider: 'google', callbackURL: '/dashboard', errorCallbackURL: '/login' });
  if (!start.ok) throw new Error(`sign-in/social failed: ${start.status}`);
  const state = new URL(((await start.json()) as { url: string }).url).searchParams.get('state')!;
  return authRequest(`/callback/google?code=test-code&state=${encodeURIComponent(state)}`, { method: 'GET', cookie: cookieOf(start) });
}

export const authContext = () => auth.$context;
