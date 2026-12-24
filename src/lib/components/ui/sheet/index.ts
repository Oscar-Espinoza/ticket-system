import { Dialog as SheetPrimitive } from 'bits-ui';

export const Sheet = SheetPrimitive.Root;
export const SheetTrigger = SheetPrimitive.Trigger;

export { default as SheetContent, type SheetSide } from './sheet-content.svelte';
export { default as SheetTitle } from './sheet-title.svelte';
export { default as SheetDescription } from './sheet-description.svelte';
