/**
 * AlertDialogAction closes the dialog after its handler, unless that calls `e.preventDefault()`;
 * bits-ui alone would leave it open. Opening focuses AlertDialogCancel.
 */
import AlertDialog from "./alert-dialog.svelte"
import AlertDialogAction from "./alert-dialog-action.svelte"
import AlertDialogCancel from "./alert-dialog-cancel.svelte"
import AlertDialogContent from "./alert-dialog-content.svelte"
import AlertDialogDescription from "./alert-dialog-description.svelte"
import AlertDialogFooter from "./alert-dialog-footer.svelte"
import AlertDialogHeader from "./alert-dialog-header.svelte"
import AlertDialogOverlay from "./alert-dialog-overlay.svelte"
import AlertDialogPortal from "./alert-dialog-portal.svelte"
import AlertDialogTitle from "./alert-dialog-title.svelte"
import AlertDialogTrigger from "./alert-dialog-trigger.svelte"

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
}
