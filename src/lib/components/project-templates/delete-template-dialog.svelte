<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { deleteProjectTemplate, type ProjectTemplateRow } from '@/lib/actions/project-templates';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import { invalidateProjectTemplates } from './template-select-state.svelte.ts';

  let { template, onClose }: { template: ProjectTemplateRow | null; onClose: () => void } =
    $props();

  const request = new ActionRunner();

  async function confirm() {
    const target = template;
    if (!target) return;
    const done = await request.run(() => deleteProjectTemplate({ id: target.id }));
    if (!done) return;
    invalidateProjectTemplates();
    toast.success(m.projects_template_deleted({ name: target.name }));
    onClose();
  }
</script>

<ConfirmDialog
  bind:open={() => template !== null, (open) => !open && onClose()}
  title={m.projects_template_delete_title({ name: template?.name ?? '' })}
  description={m.projects_template_delete_desc()}
  confirm={m.common_delete()}
  onConfirm={confirm}
  pending={request.pending}
  keepOpen
/>
