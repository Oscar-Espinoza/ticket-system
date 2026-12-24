/**
 * DialogTrigger, DialogClose and the built-in close buttons are `type="button"`, also through
 * the `child` snippet's `props`, so they never submit a form around them.
 */
import Dialog from "./dialog.svelte"
import DialogContent from "./dialog-content.svelte"
import DialogDescription from "./dialog-description.svelte"
import DialogFooter from "./dialog-footer.svelte"
import DialogHeader from "./dialog-header.svelte"
import DialogOverlay from "./dialog-overlay.svelte"
import DialogPortal from "./dialog-portal.svelte"
import DialogTitle from "./dialog-title.svelte"
import DialogTrigger from "./dialog-trigger.svelte"

export {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
