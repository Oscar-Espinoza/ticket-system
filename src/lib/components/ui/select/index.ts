/**
 * Pass `items` ([{ value, label }], the same list the SelectItems render): without it the closed
 * trigger shows the raw value ("admin", not "Admin") until the list has been opened once. For more
 * than text in the trigger, use SelectValue's `children({ selection })`. SelectLabel goes inside a SelectGroup.
 */
export { default as Select } from './select.svelte';
export { default as SelectContent } from './select-content.svelte';
export { default as SelectGroup } from './select-group.svelte';
export { default as SelectItem } from './select-item.svelte';
export { default as SelectLabel } from './select-label.svelte';
export { default as SelectSeparator } from './select-separator.svelte';
export { default as SelectTrigger } from './select-trigger.svelte';
export { default as SelectValue } from './select-value.svelte';
