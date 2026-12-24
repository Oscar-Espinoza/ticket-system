<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { updateProjectDetails } from '@/lib/actions/project-settings';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { ESTIMATE_SCALES, ESTIMATE_SCALE_LABEL, isEstimateScale } from '@/lib/estimates';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import { Draft } from '@/lib/svelte/draft.svelte';
  import Field from './field.svelte';
  import SaveBar from './save-bar.svelte';
  import TextField from './text-field.svelte';
  import type { ProjectGeneralFormProps } from './project-general-types';

  let { projectId, canEdit, ...saved }: ProjectGeneralFormProps = $props();

  const form = new FormRunner();
  const name = new Draft(() => saved.name);
  const description = new Draft(() => saved.description);
  const estimateScale = new Draft(() => (isEstimateScale(saved.estimateScale) ? saved.estimateScale : 'none'));
  const scaleItems = ESTIMATE_SCALES.map((value) => ({ value, label: ESTIMATE_SCALE_LABEL[value] }));

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const done = await form.submit(() => updateProjectDetails({
      projectId, name: name.value, description: description.value, estimateScale: estimateScale.value,
    }));
    if (done) toast.success(m.settings_project_updated_toast());
  }
</script>

<form onsubmit={save} class="flex flex-col gap-5" novalidate>
  <fieldset disabled={!canEdit} class="flex flex-col gap-5">
    <TextField {form} field="name" label={m.common_name()} bind:value={name.value} maxlength={100} required />
    <TextField
      {form}
      field="description"
      label={m.common_description()}
      bind:value={description.value}
      multiline
      maxlength={2000}
      rows={3}
      placeholder={m.settings_project_description_placeholder()}
    />
    <Field {form} field="estimateScale" label={m.settings_project_estimates()} hint={m.settings_project_estimates_hint()}>
      {#snippet children(control)}
        <SelectMenu
          {...control}
          class="w-full max-w-xs"
          options={scaleItems}
          bind:value={estimateScale.value}
          disabled={!canEdit}
        />
      {/snippet}
    </Field>
  </fieldset>
  {#if canEdit}<SaveBar {form} />{/if}
</form>
