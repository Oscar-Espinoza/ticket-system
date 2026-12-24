import { untrack } from 'svelte';
import { page } from '$app/state';

/**
 * Runs `load` now, when a value in `keys` changes, and when the page's data was loaded again (after a
 * write, or a change by someone else). A new `issue` object alone does not run it: every optimistic
 * edit makes one, before the server knows about it. `isCurrent()` is false once a later run started.
 */
export function loadWithPage<const K extends readonly (string | number | boolean | null)[]>(
  keys: () => K,
  load: (keys: K, isCurrent: () => boolean) => unknown,
) {
  const key = $derived(JSON.stringify(keys()));
  $effect(() => {
    void key;
    void page.data;
    let current = true;
    untrack(() => void load(keys(), () => current));
    return () => {
      current = false;
    };
  });
}
