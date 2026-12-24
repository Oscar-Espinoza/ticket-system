import { toast } from 'svelte-sonner';

import { m } from '@/lib/i18n';

export type ActionFailure = { ok: false; error: string; field?: string };

/**
 * Runs the server actions of one button, row or form:
 *
 *   const save = new ActionRunner();
 *   const result = await save.run(() => updateThing(input));
 *   if (!result) return; // refused or no connection: the reason is already on screen
 *   …
 *   <Button pending={save.pending}>
 *
 * It never repeats an action by itself: a lost answer may follow a change that was saved.
 */
export class ActionRunner {
  #running = $state(0);

  get pending(): boolean {
    return this.#running > 0;
  }

  /** The action's answer when it worked, else undefined. The reason goes to a toast, or to `onError`. */
  async run<T extends { ok: true } | ActionFailure>(
    action: () => Promise<T | undefined>,
    onError: (failure: Extract<T, { ok: false }>) => void = (failure) => toast.error(failure.error),
    noAnswer: string = m.common_save_offline(),
  ): Promise<Extract<T, { ok: true }> | undefined> {
    this.#running += 1;
    try {
      const result = await action();
      // No result: the action redirected, and the page is already on its way.
      if (!result) return undefined;
      if (result.ok) return result as Extract<T, { ok: true }>;
      onError(result as Extract<T, { ok: false }>);
    } catch {
      onError({ ok: false, error: noAnswer } as Extract<T, { ok: false }>);
    } finally {
      this.#running -= 1;
    }
    return undefined;
  }
}
