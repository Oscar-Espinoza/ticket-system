// Server hooks: self-hosted startup, CSRF, Better Auth session + /api/auth/*,
// the interface language, the /dashboard sign-in guard, gzip, and the density boot snippet.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { sequence } from '@sveltejs/kit/hooks';
import { building, dev } from '$app/env';
import { isAuthPath } from 'better-auth/svelte-kit';
import { and, eq, gt, sql } from 'drizzle-orm';
import { auth, CLIENT_IP_HEADER } from '@/lib/auth';
import { db } from '@/lib/db';
import { resolveDriver } from '@/lib/db-driver';
import { sessions, users } from '@/db/schema';
import { DENSITY_BOOT_SCRIPT, DENSITY_CSS } from '@/lib/density';
import { warnIfBehindUnconfiguredProxy } from '@/lib/server/proxy-warning';
import { setRequestUserLocale, withLocale } from '@/lib/server/i18n';
import { BASE_LOCALE } from '@/lib/i18n-locales';
import { paraglideMiddleware } from '@/lib/paraglide/server';

// Awaited before the first request is served (adapter-node: before listen).
// Self-hosted: apply migrations and schedule the daily jobs.
export const init: ServerInit = async () => {
  if (building || process.env.SELF_HOSTED !== 'true') return;
  const { boot } = await import('@/lib/selfhost/boot');
  await boot();
};

// SvelteKit's built-in origin check is off (vite.config.ts: trustedOrigins
// ['*']) because it would reject these legitimate cross-site posts that carry
// no Origin header: SAML ACS, OAuth token/introspect/revoke, Slack callbacks,
// and token-authenticated API calls.
// Everything else gets the same check Kit would do.
const CSRF_EXEMPT = [
  /^\/api\/auth\/sso\/saml2\/(callback|sp\/acs)(\/|$)/,
  /^\/api\/auth\/oauth2\/(token|introspect|revoke)$/,
  /^\/api\/slack\//,
  // Bearer-token / signature / CRON_SECRET routes — never cookie-authenticated,
  // so a cross-site form post can't ride a session (curl -X DELETE, -d bodies).
  /^\/api\/v1\//,
  /^\/api\/graphql$/,
  /^\/api\/webhooks\//,
  /^\/api\/cron\//,
  // MCP: bearer token only, never the session cookie (src/lib/server/mcp/http.ts).
  /^\/mcp$/,
];
const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];
const MUTATING = ['POST', 'PUT', 'PATCH', 'DELETE'];

const csrf: Handle = ({ event, resolve }) => {
  const { request, url } = event;
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (
    !dev &&
    MUTATING.includes(request.method) &&
    (!type || FORM_TYPES.includes(type)) &&
    request.headers.get('origin') !== url.origin &&
    !CSRF_EXEMPT.some((re) => re.test(url.pathname))
  ) {
    return new Response('Cross-site form submissions are forbidden', { status: 403 });
  }
  return resolve(event);
};

/**
 * The request Better Auth sees: CLIENT_IP_HEADER (its rate-limit key) is
 * always the address SvelteKit resolved, never a value the caller sent.
 * adapter-node: the socket peer, or ADDRESS_HEADER / XFF_DEPTH when an admin
 * sets them behind a proxy; adapter-vercel: Vercel's x-forwarded-for.
 */
function withClientIp(event: Parameters<Handle>[0]['event']): Request {
  const headers = new Headers(event.request.headers);
  headers.delete(CLIENT_IP_HEADER);
  try {
    const address = event.getClientAddress();
    if (address) {
      headers.set(CLIENT_IP_HEADER, address);
      if (!dev) warnIfBehindUnconfiguredProxy(address);
    }
  } catch {
    // No resolvable address (e.g. ADDRESS_HEADER set but missing): Better Auth
    // falls back to one shared bucket, which is stricter, not looser.
  }
  return new Request(event.request, { headers });
}

// Routes that never use browser session cookies (bearer tokens, signatures, health).
const NO_SESSION_COOKIE = [
  /^\/api\/v1\//,
  /^\/api\/graphql$/,
  /^\/mcp$/,
  /^\/api\/webhooks\//,
  /^\/api\/cron\//,
  /^\/api\/slack\//,
  /^\/api\/health$/,
];

const SESSION_UPDATE_AGE_MS = 24 * 60 * 60 * 1000;

function extractSignedSessionToken(cookieHeader: string, secret: string): string | null {
  const match = cookieHeader.match(/(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=([^;]+)/);
  if (!match) return null;
  let value: string;
  try {
    value = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  const dot = value.lastIndexOf('.');
  if (dot < 1) return null;
  const token = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  if (sig.length !== 44 || !sig.endsWith('=')) return null;
  const expected = createHmac('sha256', secret).update(token).digest();
  const actual = Buffer.from(sig, 'base64');
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return null;
  return token;
}

/**
 * Fast-path session lookup on local/TCP Postgres (`pg`): verifies the Better
 * Auth HMAC-SHA256 cookie signature synchronously and executes a single
 * prepared SELECT joining `session` + `user`. Still hits Postgres on every
 * request (immediate revocation preserved) and falls back to `auth.api.getSession`
 * when sliding expiry refresh is due or on Neon (where cookieCache saves an HTTP trip).
 */
async function resolveSessionFast(
  cookieHeader: string,
): Promise<{ user: App.Locals['user']; session: App.Locals['session'] } | null | undefined> {
  if (resolveDriver() !== 'pg') return undefined;
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) return undefined;
  const token = extractSignedSessionToken(cookieHeader, secret);
  if (!token) return undefined;
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.token, token), gt(sessions.expiresAt, sql`now()`)))
    .limit(1);
  if (!row) return null;
  if (Date.now() - row.session.updatedAt.getTime() >= SESSION_UPDATE_AGE_MS) return undefined;
  return {
    session: row.session as App.Locals['session'],
    user: row.user as App.Locals['user'],
  };
}

const session: Handle = async ({ event, resolve }) => {
  event.locals.user = null;
  event.locals.session = null;
  if (building) return resolve(event);
  // Answers /api/auth/* before routing.
  if (isAuthPath(event.url.toString(), auth.options)) return auth.handler(withClientIp(event));
  const cookieHeader = event.request.headers.get('cookie');
  if (!cookieHeader || NO_SESSION_COOKIE.some((re) => re.test(event.url.pathname))) {
    return resolve(event);
  }
  const fast = await resolveSessionFast(cookieHeader);
  const s = fast !== undefined ? fast : await auth.api.getSession({ headers: event.request.headers });
  event.locals.user = s?.user ?? null;
  event.locals.session = s?.session ?? null;
  if (s?.user) setRequestUserLocale(event.request, (s.user as { locale?: unknown }).locale);
  return resolve(event);
};

// Interface language for the rest of the request (src/lib/server/i18n.ts):
// m.*() messages, getLocale() and the Intl formatters in server code, loads,
// remote functions and SSR all see it. Fills <html lang="%paraglide.lang%">.
//
// Machine-facing routes always run in English, whoever calls them: their
// output is read by programs (REST/GraphQL clients, AI assistants over MCP,
// project exports that are imported again, Slack, webhook senders, cron), so
// labels like a priority's name and error texts must not change with the
// caller's language. Emails a cron job sends still go out in each recipient's
// language (withLocale in src/lib/server/i18n.ts).
const ENGLISH_ONLY = [
  /^\/api\/v1\//,
  /^\/api\/graphql$/,
  /^\/mcp$/,
  /^\/api\/projects\/[^/]+\/export(\/|$)/,
  /^\/api\/slack\//,
  /^\/api\/webhooks\//,
  /^\/api\/cron\//,
];

const HEAD_CHUNK_LIMIT = 1500;

function replaceInHead(html: string, fn: (head: string) => string): string {
  if (html.length <= HEAD_CHUNK_LIMIT) return fn(html);
  return fn(html.slice(0, HEAD_CHUNK_LIMIT)) + html.slice(HEAD_CHUNK_LIMIT);
}

const i18n: Handle = ({ event, resolve }) => {
  if (ENGLISH_ONLY.some((re) => re.test(event.url.pathname))) {
    return withLocale(BASE_LOCALE, () => resolve(event));
  }
  return paraglideMiddleware(event.request, ({ locale }) =>
    resolve(event, {
      transformPageChunk: ({ html }) => replaceInHead(html, (head) => head.replace('%paraglide.lang%', locale)),
    }),
  );
};

// Signed-out requests under /dashboard go to /login before any load runs. A
// layout load does not protect its pages' __data.json requests (they run in
// parallel), so data requests are covered here too: SvelteKit turns a 30x
// answer from handle into a JSON redirect for them. Remote functions answer
// 'Not authenticated' themselves.
const dashboardGuard: Handle = ({ event, resolve }) => {
  const { pathname } = event.url;
  const dashboard = pathname === '/dashboard' || pathname.startsWith('/dashboard/');
  if (dashboard && !event.locals.user && !event.isRemoteRequest) {
    return new Response(null, { status: 303, headers: { location: '/login' } });
  }
  return resolve(event);
};

// Fills the %density.*% placeholders in src/app.html (both live inside <head> well before byte 1500).
const density: Handle = ({ event, resolve }) =>
  resolve(event, {
    transformPageChunk: ({ html }) =>
      replaceInHead(html, (head) =>
        head
          .replace('%density.script%', () => DENSITY_BOOT_SCRIPT)
          .replace('%density.css%', () => DENSITY_CSS),
      ),
  });

// adapter-node doesn't compress SSR/JSON responses (only prebuilt static
// files). Compress text responses here unless
// running on Vercel (its edge compresses) or the client doesn't accept gzip.
// Event streams are left alone so SSE events aren't held in the compressor.
const COMPRESSIBLE = /^(text\/html|text\/plain|text\/csv|application\/json|application\/javascript|image\/svg\+xml)/;
const compress: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  if (dev || process.env.VERCEL || event.request.method === 'HEAD' || !response.body) return response;
  const type = response.headers.get('content-type') ?? '';
  if (!COMPRESSIBLE.test(type) || response.headers.has('content-encoding')) return response;
  if (!/\bgzip\b/.test(event.request.headers.get('accept-encoding') ?? '')) return response;
  // Small JSON responses (<8 KB) already fit in a handful of TCP packets; skip zlib CPU on them.
  const minBytes = type.startsWith('application/json') ? 8192 : 1024;
  const length = Number(response.headers.get('content-length') ?? NaN);
  if (length < minBytes) return response;
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.byteLength < minBytes) {
    return new Response(buf, { status: response.status, statusText: response.statusText, headers: response.headers });
  }
  const compressed = gzipSync(buf, { level: 1 });
  const headers = new Headers(response.headers);
  headers.set('content-encoding', 'gzip');
  headers.set('content-length', String(compressed.byteLength));
  headers.append('vary', 'Accept-Encoding');
  return new Response(compressed, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

const appHandle = sequence(csrf, session, i18n, dashboardGuard, density);

// Fast path for bearer/machine routes (all CSRF-exempt, cookie-free, English-only,
// non-HTML): skips session lookup, Paraglide middleware, dashboard guard and density transform.
const coreHandle: Handle = ({ event, resolve }) => {
  if (NO_SESSION_COOKIE.some((re) => re.test(event.url.pathname))) {
    event.locals.user = null;
    event.locals.session = null;
    return withLocale(BASE_LOCALE, () => resolve(event));
  }
  return appHandle({ event, resolve });
};

export const handle = sequence(compress, coreHandle);

export const handleError: HandleServerError = ({ kind, error, event }) => {
  if (kind === 'unknown') {
    console.error(`[error] ${event.request.method} ${event.url.pathname}`, error);
    return { message: 'Internal Error', status: 500 };
  }
  return undefined;
};
