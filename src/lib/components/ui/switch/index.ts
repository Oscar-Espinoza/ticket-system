/**
 * `checked={x}` flips at once and only follows `x` when it changes. When the switch must wait for
 * the server, bind a function: `bind:checked={() => !!url, (on) => toggle(on)}`.
 */
export { default as Switch } from './switch.svelte';
