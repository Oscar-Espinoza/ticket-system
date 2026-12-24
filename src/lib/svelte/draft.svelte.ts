/**
 * What someone is typing over a saved value. It starts again from the saved one when that changes, but not
 * when a refresh brings the same value back (`$derived(saved.name)` alone would drop the typed text then).
 *
 *   const name = new Draft(() => saved.name);
 *   <Input bind:value={name.value} />
 */
export class Draft<T> {
  readonly #read: () => T;
  readonly #saved = $derived.by(() => this.#read());
  value = $derived(this.#saved);

  constructor(saved: () => T) {
    this.#read = saved;
  }
}
