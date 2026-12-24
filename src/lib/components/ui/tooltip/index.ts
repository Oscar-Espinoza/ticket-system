import { Tooltip as TooltipPrimitive } from 'bits-ui';

/** Needs a <TooltipProvider> above it (the root layout has one). Content is portaled to <body>. */
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export { default as TooltipContent } from './tooltip-content.svelte';
export { default as TooltipProvider } from './tooltip-provider.svelte';
