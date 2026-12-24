<script lang="ts">
  import { m } from '@/lib/i18n';
  import Loader2Icon from '@lucide/svelte/icons/loader-circle';
  import UnplugIcon from '@lucide/svelte/icons/unplug';

  import { Button } from '@/lib/components/ui/button';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';

  let {
    name,
    description,
    disabled,
    pending,
    onConfirm,
  }: {
    name: string;
    description: string;
    disabled: boolean;
    pending: boolean;
    onConfirm: () => void;
  } = $props();
</script>

<ConfirmDialog
  title={m.settings_dev_disconnect_title({ name })}
  {description}
  confirm={m.settings_dev_disconnect()}
  {onConfirm}
  size="default"
>
  {#snippet trigger({ props })}
    <Button {...props} variant="ghost" size="sm" {disabled}>
      {#if pending}<Loader2Icon class="animate-spin" />{:else}<UnplugIcon />{/if}
      {m.settings_dev_disconnect()}
    </Button>
  {/snippet}
</ConfirmDialog>
