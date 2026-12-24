<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { updateProjectDetails } from '@/lib/actions/project-settings';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { Input } from '@/lib/components/ui/input';
  import { Textarea } from '@/lib/components/ui/textarea';
  import { ESTIMATE_SCALES, ESTIMATE_SCALE_LABEL, isEstimateScale } from '@/lib/estimates';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import Field from './field.svelte';
  import SaveBar from './save-bar.svelte';
  import type { ProjectGeneralFormProps } from './project-general-types';

  let { projectId, canEdit, ...saved }: ProjectGeneralFormProps = $props();

  const form = new FormRunner();
  // What is typed, until the saved value changes.
  let name = $derived(saved.name);
  let description = $derived(saved.description);
  let estimateScale = $derived(isEstimateScale(saved.estimateScale) ? saved.estimateScale : 'none');
  const scaleItems = ESTIMATE_SCALES.map((value) => ({ value, label: ESTIMATE_SCALE_LABEL[value] }));

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const done = await form.submit(() => updateProjectDetails({ projectId, name, description, estimateScale }));
    if (done) toast.success(m.settings_project_updated_toast());
  }
</script>

<form onsubmit={save} class="flex flex-col gap-5" novalidate>
  <fieldset disabled={!canEdit} class="flex flex-col gap-5">
    <Field id="project-name" label={m.common_name()} error={form.errors.name}>
      <Input
        id="project-name"
        bind:value={name}
        maxlength={100}
        required
        aria-invalid={!!form.errors.name}
        aria-describedby={form.errors.name ? 'project-name-error' : undefined}
      />
    </Field>
    <Field id="project-description" label={m.common_description()} error={form.errors.description}>
      <Textarea
        id="project-description"
        bind:value={description}
        maxlength={2000}
        rows={3}
        placeholder={m.settings_project_description_placeholder()}
        aria-invalid={!!form.errors.description}
      />
    </Field>
    <Field
      id="project-estimates"
      label={m.settings_project_estimates()}
      hint={m.settings_project_estimates_hint()}
      error={form.errors.estimateScale}
    >
      <SelectMenu
        id="project-estimates"
        class="w-full max-w-xs"
        options={scaleItems}
        bind:value={estimateScale}
        disabled={!canEdit}
      />
    </Field>
  </fieldset>
  {#if canEdit}<SaveBar {form} />{/if}
</form>
