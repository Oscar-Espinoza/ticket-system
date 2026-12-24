import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui';

/**
 * An item's `onSelect` can call `e.preventDefault()` to keep the menu open. DropdownMenuTrigger is
 * `type="button"`, also through the `child` snippet's `props`. Arrow keys stop at the ends.
 */
export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuSub = DropdownMenuPrimitive.Sub;
export const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

export { default as DropdownMenuTrigger } from './dropdown-menu-trigger.svelte';
export { default as DropdownMenuContent } from './dropdown-menu-content.svelte';
export { default as DropdownMenuLabel } from './dropdown-menu-label.svelte';
export { default as DropdownMenuItem } from './dropdown-menu-item.svelte';
export { default as DropdownMenuRadioItem } from './dropdown-menu-radio-item.svelte';
export { default as DropdownMenuSeparator } from './dropdown-menu-separator.svelte';
export { default as DropdownMenuShortcut } from './dropdown-menu-shortcut.svelte';
export { default as DropdownMenuSubTrigger } from './dropdown-menu-sub-trigger.svelte';
export { default as DropdownMenuSubContent } from './dropdown-menu-sub-content.svelte';
