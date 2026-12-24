/** Needs a <TooltipProvider> above it (the root layout has one). Content is portaled to <body>. */
import Root from './tooltip.svelte';
import Trigger from './tooltip-trigger.svelte';
import Content from './tooltip-content.svelte';
import Provider from './tooltip-provider.svelte';

export { Root as Tooltip, Trigger as TooltipTrigger, Content as TooltipContent, Provider as TooltipProvider };
