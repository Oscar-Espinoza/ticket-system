<script lang="ts">
  import { AlertDialog as AlertDialogPrimitive } from "bits-ui"
  import { setAlertDialogClose } from "./alert-dialog-context"

  let {
    open = $bindable(false),
    onOpenChange,
    ...restProps
  }: AlertDialogPrimitive.RootProps = $props()

  function setOpen(next: boolean) {
    if (open === next) return
    open = next
    onOpenChange?.(next)
  }

  setAlertDialogClose(() => setOpen(false))
</script>

<AlertDialogPrimitive.Root bind:open={() => open, setOpen} {...restProps} />
