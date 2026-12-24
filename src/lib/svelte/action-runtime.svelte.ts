// Client half of the transport shared by every generated src/lib/actions/*.ts
// (see scripts/gen-remote-actions.mjs).

import { goto } from '$app/navigation';
import type { Transported } from '@/lib/action-transport';
import { refreshAfterWrite, wroteUpTo } from '@/lib/svelte/refresh.svelte';

/** Navigates when the action redirected; otherwise refreshes (if the action marks itself with refreshesData()) and returns the value. */
export async function settle<T>(out: Transported<T>, refresh: boolean): Promise<T> {
  if (!out.ok) {
    await goto(out.redirect, { refreshAll: true });
    return undefined as T;
  }
  if (out.token) wroteUpTo(out.token);
  if (refresh) await refreshAfterWrite();
  return out.value;
}
