<!-- Confirm deleting a saved view. -->
<script lang="ts">
  import { toast } from 'svelte-sonner';

  import { deleteView } from '@/lib/actions/views';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';
  import { m } from '@/lib/i18n';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import type { ViewListItem } from './view-list.svelte';

  let { view, onClose }: { view: ViewListItem | null; onClose: () => void } = $props();

  const request = new ActionRunner();

  async function confirm() {
    if (!view) return;
    const target = view;
    const done = await request.run(() => deleteView({ id: target.id }));
    if (!done) return;
    toast.success(m.editor_view_deleted({ name: target.name }));
    // The action wrapper already refreshed the page data.
    onClose();
  }
</script>

<ConfirmDialog
  bind:open={() => view !== null, (open) => !open && onClose()}
  title={m.editor_view_delete_title({ name: view?.name ?? '' })}
  description={view?.shared ? m.editor_view_delete_shared() : m.editor_view_delete_private()}
  confirm={m.editor_view_delete()}
  onConfirm={confirm}
  size="default"
  pending={request.pending}
  keepOpen
/>
