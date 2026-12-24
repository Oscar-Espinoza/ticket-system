import { ActionRunner, type ActionFailure } from '@/lib/svelte/action-runner.svelte';

/**
 * Shows a change before the server has saved it:
 *
 *   const list = new Optimistic(() => milestones, (current, id: string) => current.filter((m) => m.id !== id));
 *   list.current                                                  what to show
 *   void list.save(() => deleteMilestone({ projectId, id }), id)   shows it without `id` right away
 *
 * The actions refresh the page data before they answer, so when the last running save
 * ends the changes are dropped and the server's data shows: the saved value, or the old one
 * when the action was refused (the reason goes to a toast).
 */
export class Optimistic<T, Change> {
  #saved: () => T;
  #apply: (state: T, change: Change) => T;
  #changes = $state.raw<Change[]>([]);
  #request = new ActionRunner();
  #current = $derived.by(() => this.#changes.reduce(this.#apply, this.#saved()));

  constructor(saved: () => T, apply: (state: T, change: Change) => T) {
    this.#saved = saved;
    this.#apply = apply;
  }

  get current(): T {
    return this.#current;
  }

  /** True while any save is running. */
  get pending(): boolean {
    return this.#request.pending;
  }

  /** The action's answer when it worked, else undefined. */
  async save<R extends { ok: true } | ActionFailure>(action: () => Promise<R>, change?: Change) {
    if (change !== undefined) this.#changes = [...this.#changes, change];
    const result = await this.#request.run(action);
    if (!this.pending) this.#changes = [];
    return result;
  }
}

/** For a change that is a patch of the shown row. */
export const mergePatch = <T extends object>(current: T, patch: Partial<T>): T => ({ ...current, ...patch });
