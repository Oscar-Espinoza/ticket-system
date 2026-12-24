<script lang="ts">
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { updateProjectParent } from '@/lib/actions/project-settings';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import Field from './field.svelte';
  import SaveBar from './save-bar.svelte';
  import type { ProjectGeneralFormProps } from './project-general-types';

  let { projectId, workspaceId, parentId, parentOptions, canEdit }: ProjectGeneralFormProps =
    $props();

  const form = new FormRunner();
  let value = $state(untrack(() => parentId ?? null));
  const disabled = $derived(!canEdit || !workspaceId);
  const options = $derived([
    { value: null, label: m.settings_project_no_parent(), project: undefined },
    ...parentOptions.map((project) => ({
      value: project.id,
      label: `${project.ticketKey} ${project.name}`,
      project,
    })),
  ]);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const saved = await form.submit(() => updateProjectParent({ projectId, parentId: value }));
    if (saved) toast.success(m.settings_project_parent_updated_toast());
  }
</script>

<form onsubmit={save} class="flex flex-col gap-3" novalidate>
  <Field {form} field="parentId" label={m.settings_project_parent_label()} hint={m.settings_project_parent_hint()}>
    {#snippet children(control)}
      <SelectMenu {...control} class="w-full max-w-xs" {options} bind:value {disabled}>
        {#snippet option({ label, project })}
          {#if project}<span class="font-mono text-xs text-muted-foreground">{project.ticketKey}</span>{/if}
          {project?.name ?? label}
        {/snippet}
      </SelectMenu>
    {/snippet}
  </Field>
  {#if !disabled}
    <SaveBar
      {form}
      changed={value !== (parentId ?? null)}
      label={m.settings_project_save_parent()}
      variant="outline"
    />
  {/if}
</form>
