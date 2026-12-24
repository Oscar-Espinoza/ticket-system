<script lang="ts">
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { updateProjectVisibility, type ProjectVisibility } from '@/lib/actions/project-settings';
  import { Label } from '@/lib/components/ui/label';
  import { RadioGroup, RadioGroupItem } from '@/lib/components/ui/radio-group';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import SaveBar from './save-bar.svelte';
  import type { ProjectGeneralFormProps } from './project-general-types';

  const VISIBILITY_COPY: Record<ProjectVisibility, { label: string; hint: string }> = {
    private: {
      label: m.settings_project_vis_private(),
      hint: m.settings_project_vis_private_hint(),
    },
    workspace: {
      label: m.settings_project_vis_workspace(),
      hint: m.settings_project_vis_workspace_hint(),
    },
  };

  const OPTIONS = Object.keys(VISIBILITY_COPY) as ProjectVisibility[];

  let { projectId, visibility, workspaceId, canEdit }: ProjectGeneralFormProps = $props();

  const form = new FormRunner();
  let value = $state<ProjectVisibility>(untrack(() => visibility));
  const disabled = $derived(!canEdit || !workspaceId);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const saved = await form.submit(() => updateProjectVisibility({ projectId, visibility: value }));
    if (saved) toast.success(m.settings_project_visibility_updated_toast());
  }
</script>

<form onsubmit={save} class="flex flex-col gap-3" novalidate>
  <fieldset class="flex flex-col gap-2" {disabled}>
    <legend class="mb-2 text-sm font-medium">{m.settings_project_visibility()}</legend>
    <RadioGroup
      {value}
      onValueChange={(next) => (value = next as ProjectVisibility)}
      {disabled}
      class="gap-3"
    >
      {#each OPTIONS as option (option)}
        <div class="flex items-start gap-2.5">
          <RadioGroupItem id="visibility-{option}" value={option} class="mt-0.5" />
          <Label for="visibility-{option}" class="flex flex-col items-start gap-0.5">
            <span>{VISIBILITY_COPY[option].label}</span>
            <span class="text-xs font-normal text-muted-foreground">
              {VISIBILITY_COPY[option].hint}
            </span>
          </Label>
        </div>
      {/each}
    </RadioGroup>
    {#if form.errors.visibility}
      <p role="alert" class="text-xs text-destructive">{form.errors.visibility}</p>
    {/if}
  </fieldset>
  {#if !disabled}
    <SaveBar {form} changed={value !== visibility} label={m.settings_project_save_visibility()} variant="outline" />
  {/if}
</form>
