// Account profile: the Better Auth user row (name, avatar) plus the app's
// user_profile row (title, bio, timezone). The session decides whose profile
// changes — no user id is ever read from the form.

import { headers } from '@/lib/kit/request';

import { userAction } from '@/lib/action-auth';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { userProfiles } from '@/db/schema';
import { fail, failFields, refreshesData, trimmed, type ActionResult } from '@/lib/server/action-kit';
import { getSession } from '@/lib/session';
import { nameRuleMessage, validUserName } from '@/lib/auth-rules';
import { m, toAppLocale } from '@/lib/i18n';

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const updateProfile = userAction(async (
  input: { name: string; image: string; title: string; bio: string; timezone: string },
  { userId, user },
): Promise<ActionResult> => {
  const name = trimmed(input.name);
  const image = trimmed(input.image);
  const title = trimmed(input.title);
  const bio = trimmed(input.bio);
  const timezone = trimmed(input.timezone);

  const refused = failFields({
    name: !name ? m.settings_err_name_required() : !validUserName(name) && nameRuleMessage(),
    // Only http(s): the value lands in <img src> for every teammate.
    image: image && (image.length > 2048 || !isHttpUrl(image)) && m.settings_err_image_url(),
    title: title.length > 100 && m.settings_err_title_max(),
    bio: bio.length > 1000 && m.settings_err_bio_max(),
    timezone: timezone && !isTimeZone(timezone) && m.settings_err_timezone(),
  });
  if (refused) return refused;

  // Through Better Auth (not a raw UPDATE) so it rewrites the session cookie
  // cache — otherwise the sidebar would show the old name for up to 5 minutes.
  if (name !== user.name || (image || null) !== (user.image ?? null)) {
    try {
      await auth.api.updateUser({
        body: { name, image: image || null },
        headers: await headers(),
      });
    } catch {
      return fail(m.settings_err_update_account());
    }
  }

  const now = new Date();
  const profile = {
    title: title || null,
    bio: bio || null,
    timezone: timezone || null,
    updatedAt: now,
  };
  await db
    .insert(userProfiles)
    .values({ userId: userId, ...profile, createdAt: now })
    .onConflictDoUpdate({ target: userProfiles.userId, set: profile });

  refreshesData();
  return { ok: true };
});

/**
 * Interface language: 'en' | 'es', or null to follow the browser
 * (Accept-Language). Through Better Auth's updateUser so the session cookie
 * cache — which the language hook reads (src/lib/server/i18n.ts) — follows at
 * once. The browser reloads after this (language-form.svelte).
 */
export async function updateLanguage(locale: string | null): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session?.user) return { ok: false, error: m.error_not_authenticated() };
  const value = locale === null ? null : toAppLocale(locale);
  if (locale !== null && !value) return { ok: false, error: m.settings_language_unknown() };
  try {
    await auth.api.updateUser({ body: { locale: value }, headers: await headers() });
  } catch {
    return { ok: false, error: m.settings_language_save_failed() };
  }
  return { ok: true };
}
