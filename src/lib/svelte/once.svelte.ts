/**
 * Becomes true the first time `when()` is and stays true. For a dialog that is loaded
 * when first opened and then kept, so what was typed is still there after closing it.
 */
export function once(when: () => boolean) {
  let seen = $state(false);
  $effect.pre(() => {
    if (when()) seen = true;
  });
  return {
    get current() {
      return seen;
    },
  };
}
