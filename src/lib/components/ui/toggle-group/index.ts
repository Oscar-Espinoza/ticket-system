/**
 * Pressing the active item of a single group calls `onValueChange` with "". To refuse a value, bind
 * a function: `bind:value={() => current, (v) => v && setCurrent(v)}`. The group's variant, size and
 * spacing win over an item's own.
 */
import Root from './toggle-group.svelte';
import Item from './toggle-group-item.svelte';

export { Root as ToggleGroup, Item as ToggleGroupItem };
export {
  getToggleGroupContext,
  setToggleGroupContext,
  type ToggleGroupContextValue,
} from './toggle-group-context.svelte';
