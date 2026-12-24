import { SvelteSet } from 'svelte/reactivity';
import { toast } from 'svelte-sonner';

import { m } from '@/lib/i18n';

export type ActionFailure = {
  ok: false;
  error: string;
  field?: string;
  errors?: FieldErrors;
};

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

type FieldErrors = Partial<Record<string, string>>;

/**
 * An ActionRunner for a form: the reasons for a refusal stay on screen until the next answer.
 *
 *   const form = new FormRunner();
 *   if (await form.submit(() => updateThing(input))) toast.success(…);
 *   …
 *   <TextField {form} field="name" … />
 *   <SaveBar {form} /> or <FormDialog {form}>
 */
export class FormRunner extends ActionRunner {
  /** By field; `form` holds a reason that belongs to no field. */
  errors = $state.raw<FieldErrors>({});

  readonly #placed = new SvelteSet<string>();

  /** Says that `field` shows its own reason while it is on screen. */
  place(field: string): () => void {
    this.#placed.add(field);
    return () => this.#placed.delete(field);
  }

  /** The reason no field on screen shows, so the form has to. */
  get error(): string | undefined {
    return Object.keys(this.errors)
      .filter((field) => !this.#placed.has(field))
      .map((field) => this.errors[field])
      .find(Boolean);
  }

  refuse(error: string, field = 'form'): void {
    this.errors = { [field]: error };
  }

  /** Forgets the reasons: all of them, or what a change to one field makes out of date. */
  clear(field?: string): void {
    if (Object.keys(this.errors).length === 0) return;
    this.errors = field ? { ...this.errors, [field]: undefined, form: undefined } : {};
  }

  async submit<T extends { ok: true } | ActionFailure>(
    action: () => Promise<T | undefined>,
    noAnswer?: string,
  ): Promise<Extract<T, { ok: true }> | undefined> {
    const result = await this.run(
      action,
      ({ errors, error, field = 'form' }) => (this.errors = errors ?? { [field]: error }),
      noAnswer,
    );
    if (result) this.clear();
    return result;
  }
}
