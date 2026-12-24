<script lang="ts">
  import { toast } from 'svelte-sonner';

  import { deleteLabel } from '@/lib/actions/labels';
  import type { ProjectLabel } from '@/lib/project-data-types';
  import { m } from '@/lib/i18n';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';

  let {
    projectId,
    label,
    count,
    onClose,
  }: {
    projectId: string;
    label: ProjectLabel | null;
    count: number;
    onClose: () => void;
  } = $props();

  const request = new ActionRunner();

  async function confirm() {
    // The dialog closes right after this handler (onClose nulls `label`), so
    // keep the label this run is for.
    const target = label;
    if (!target) return;
    const done = await request.run(() => deleteLabel({ projectId, id: target.id }));
    if (!done) return;
    toast.success(m.settings_labels_deleted_toast({ name: target.name }));
    onClose();
  }
</script>

<ConfirmDialog
  bind:open={() => label !== null, (open) => !open && onClose()}
  title={m.settings_labels_delete_title({ name: label?.name ?? '' })}
  description={count > 0
    ? m.settings_labels_delete_in_use({ issues: m.common_issue_count({ count }) })
    : m.settings_labels_delete_unused()}
  confirm={m.settings_labels_delete_label()}
  onConfirm={confirm}
  size="default"
  pending={request.pending}
/>
