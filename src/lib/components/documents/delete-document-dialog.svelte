<!-- Confirm-and-delete for one document. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { deleteDocument } from '@/lib/actions/documents';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';

  let {
    document,
    onOpenChange,
    onDeleted,
  }: {
    document: { id: string; title: string } | null;
    onOpenChange: (open: boolean) => void;
    onDeleted: () => void;
  } = $props();

  const request = new ActionRunner();

  async function remove() {
    if (!document) return;
    const { id } = document;
    const done = await request.run(() => deleteDocument({ id }));
    if (!done) return;
    toast.success(m.auth_docs_deleted());
    onDeleted();
  }
</script>

<ConfirmDialog
  bind:open={() => document !== null, onOpenChange}
  title={m.auth_docs_delete_title({ title: document?.title ?? '' })}
  description={m.auth_docs_delete_description()}
  confirm={m.common_delete()}
  onConfirm={remove}
  size="default"
  pending={request.pending}
/>
