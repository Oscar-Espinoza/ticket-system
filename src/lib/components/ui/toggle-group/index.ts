/**
 * Pressing the active item of a single group calls `onValueChange` with "". To refuse a value, bind
 * a function: `bind:value={() => current, (v) => v && setCurrent(v)}`.
 */
export { default as ToggleGroup } from './toggle-group.svelte';
export { default as ToggleGroupItem } from './toggle-group-item.svelte';
