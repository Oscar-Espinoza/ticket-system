import { ContextMenu as ContextMenuPrimitive } from 'bits-ui';

/** An item's `onSelect` can call `e.preventDefault()` to keep the menu open. Arrow keys stop at the ends. */
export const ContextMenu = ContextMenuPrimitive.Root;
export const ContextMenuSub = ContextMenuPrimitive.Sub;

export { default as ContextMenuTrigger } from './context-menu-trigger.svelte';
export { default as ContextMenuContent } from './context-menu-content.svelte';
export { default as ContextMenuCheckboxItem } from './context-menu-checkbox-item.svelte';
export { default as ContextMenuSubContent } from './context-menu-sub-content.svelte';
export {
  DropdownMenuItem as ContextMenuItem,
  DropdownMenuLabel as ContextMenuLabel,
  DropdownMenuSeparator as ContextMenuSeparator,
  DropdownMenuShortcut as ContextMenuShortcut,
  DropdownMenuSubTrigger as ContextMenuSubTrigger,
} from '@/lib/components/ui/dropdown-menu';
