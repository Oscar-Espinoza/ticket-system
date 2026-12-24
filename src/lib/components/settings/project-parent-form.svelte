<script lang="ts">
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';

  import { updateProjectParent, type ProjectSettingsState } from '@/lib/actions/project-settings';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { createActionState, useResultToast } from './action-state.svelte';
  import Field from './field.svelte';
  import type { ProjectGeneralFormProps } from './project-general-types';

  let { projectId, workspaceId, parentId, parentOptions, canEdit }: ProjectGeneralFormProps =
    $props();

  const form = createActionState<ProjectSettingsState>(updateProjectParent, {});
  useResultToast(() => form.state, m.settings_project_parent_updated_toast());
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
</script>

<form onsubmit={form.onsubmit} class="flex flex-col gap-3" novalidate>
  <input type="hidden" name="projectId" value={projectId} />
  <input type="hidden" name="parentId" value={value ?? ''} />
  <Field
    id="project-parent"
    label={m.settings_project_parent_label()}
    hint={m.settings_project_parent_hint()}
    error={form.state.errors?.parentId}
  >
    <SelectMenu id="project-parent" class="w-full max-w-xs" {options} bind:value {disabled}>
      {#snippet option({ label, project })}
        {#if project}<span class="font-mono text-xs text-muted-foreground">{project.ticketKey}</span>{/if}
        {project?.name ?? label}
      {/snippet}
    </SelectMenu>
  </Field>
  {#if !disabled}
    <div>
      {#if value === (parentId ?? null)}<p class="mb-2 text-xs text-muted-foreground">{m.common_unsaved()}</p>{/if}
      {#if form.networkError || form.state.errors?.server}
        <p role="alert" class="mb-2 text-sm text-destructive">{form.networkError ?? form.state.errors?.server}</p>
      {/if}
      <Button
        type="submit"
        variant="outline"
        pending={form.pending}
        disabled={value === (parentId ?? null)}
      >
        {m.settings_project_save_parent()}
      </Button>
    </div>
  {/if}
</form>
