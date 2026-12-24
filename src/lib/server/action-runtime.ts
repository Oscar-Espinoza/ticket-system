// Server half of the transport shared by every generated src/lib/remote/*.remote.ts
// (see scripts/gen-remote-actions.mjs).

import { isRedirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import type { Transported } from '@/lib/action-transport';
import { answer, didWrite } from '@/lib/server/action-kit';
import { getChangeToken } from '@/lib/sync/change-token';

/** Runs the action; a thrown redirect() travels as data, anything else rethrows. */
export async function run<T>(fn: () => T): Promise<Transported<Awaited<T>>> {
  try {
    // Builders like projectAction already answer a refuse(); this covers an action written without one.
    const value = await answer(async () => fn());
    return { ok: true, value, token: await tokenAfterWrite() };
  } catch (err) {
    if (isRedirect(err)) return { ok: false, redirect: err.location };
    throw err;
  }
}

/** After a write from a project page: that project's change token, so the page knows its own change when the live stream reports it. */
async function tokenAfterWrite(): Promise<string | undefined> {
  const { request, locals } = getRequestEvent();
  if (!locals.user || !didWrite(request)) return undefined;
  const projectId = /^\/dashboard\/projects\/([^/]+)/.exec(request.headers.get('x-sveltekit-pathname') ?? '')?.[1];
  if (!projectId) return undefined;
  // The write is done: a failure here only costs one extra refresh.
  return (await getChangeToken(decodeURIComponent(projectId), locals.user.id).catch(() => null)) ?? undefined;
}

/** Rebuilds the FormData a client wrapper sent as `entries` (repeated keys keep their order). */
export function formData(entries: [string, string][]): FormData {
  const fd = new FormData();
  for (const [k, v] of entries) fd.append(k, v);
  return fd;
}
