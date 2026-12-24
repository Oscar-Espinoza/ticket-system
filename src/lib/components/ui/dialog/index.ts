import { Dialog as DialogPrimitive } from 'bits-ui';

/**
 * DialogTrigger, DialogClose and the built-in close buttons are `type="button"`, also through
 * the `child` snippet's `props`, so they never submit a form around them.
 */
export const Dialog = DialogPrimitive.Root;

export { default as DialogContent } from './dialog-content.svelte';
export { default as DialogDescription } from './dialog-description.svelte';
export { default as DialogFooter } from './dialog-footer.svelte';
export { default as DialogHeader } from './dialog-header.svelte';
export { default as DialogTitle } from './dialog-title.svelte';
export { default as DialogTrigger } from './dialog-trigger.svelte';
