import { Popover as PopoverPrimitive } from 'bits-ui';

/**
 * Content is always portaled to <body> and does not trap focus (pass `trapFocus` to opt in).
 * It opens next to the trigger, or next to `customAnchor`.
 */
export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export { default as PopoverContent } from './popover-content.svelte';
