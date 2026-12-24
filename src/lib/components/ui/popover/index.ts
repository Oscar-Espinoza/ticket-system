/**
 * Content is always portaled to <body> and does not trap focus (pass `trapFocus` to opt in).
 * It opens next to the trigger, or next to `customAnchor`.
 */
import Root from './popover.svelte';
import Content from './popover-content.svelte';
import Trigger from './popover-trigger.svelte';

export {
  Root as Popover,
  Content as PopoverContent,
  Trigger as PopoverTrigger,
};
