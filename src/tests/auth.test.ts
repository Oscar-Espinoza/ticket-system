// Real Better Auth email/password integration checks (AUTH-01, AUTH-03, AUTH-04, MAX_NAME_LENGTH).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { users } from '@/db/schema';

vi.mock('$app/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$app/server')>()),
  getRequestEvent: () => undefined,
}));

const createdEmails: string[] = [];
const uniqueEmail = (tag: string) => {
  const email = `user-${tag}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`;
  createdEmails.push(email);
  return email;
};

describe('Email/password authentication (AUTH-01, AUTH-03, AUTH-04)', () => {
  beforeAll(() => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  });
  afterAll(async () => {
    if (createdEmails.length) await db.delete(users).where(inArray(users.email, createdEmails));
  });

  it('rejects short passwords and overlong names without creating a user row', async () => {
    const shortEmail = uniqueEmail('shortpw');
    const shortRes = await auth.api.signUpEmail({ body: { name: 'Short', email: shortEmail, password: 'short' }, asResponse: true });
    expect(shortRes.status).toBe(400);
    expect((await shortRes.json()).code).toBe('PASSWORD_TOO_SHORT');
    expect(await db.select().from(users).where(eq(users.email, shortEmail))).toEqual([]);

    const longEmail = uniqueEmail('longname');
    await expect(auth.api.signUpEmail({ body: { name: '`x'.repeat(150_000), email: longEmail, password: 'password123' } })).rejects.toMatchObject({ statusCode: 400 });
    expect(await db.select().from(users).where(eq(users.email, longEmail))).toEqual([]);
  });

  it('signs up, rejects duplicate email, signs in with session cookie, and revokes session on signOut', async () => {
    const email = uniqueEmail('flow');
    const password = 'password123';

    const first = await auth.api.signUpEmail({ body: { name: 'Flow User', email, password }, asResponse: true });
    expect(first.ok).toBe(true);
    expect(await db.select().from(users).where(eq(users.email, email))).toHaveLength(1);

    const dupe = await auth.api.signUpEmail({ body: { name: 'Second', email, password }, asResponse: true });
    expect(dupe.status).toBe(422);
    expect((await dupe.json()).code).toMatch(/^USER_ALREADY_EXISTS/);
    expect(await db.select().from(users).where(eq(users.email, email))).toHaveLength(1);

    const signInRes = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
    expect(signInRes.ok).toBe(true);
    const cookie = signInRes.headers.get('set-cookie')!;
    expect(cookie).toContain('better-auth');
    expect((await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.email).toBe(email);

    const signOutRes = await auth.api.signOut({ headers: new Headers({ cookie }), asResponse: true });
    expect(signOutRes.ok).toBe(true);
    const cleared = signOutRes.headers.get('set-cookie') ?? cookie;
    expect(await auth.api.getSession({ headers: new Headers({ cookie: cleared }) })).toBeNull();
  });
});
