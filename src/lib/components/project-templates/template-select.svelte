<!--
  Template picker for the create-project dialogs. Templates come from
  useProjectTemplates(enabled) (template-select.svelte.ts, re-exported below).
  `templates` is undefined while loading; `value` '' = default workflow.
-->
<script module lang="ts">
  export { invalidateProjectTemplates, useProjectTemplates } from './template-select-state.svelte.ts';
</script>

<script lang="ts">
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import type { FieldControl } from '@/lib/components/settings/field.svelte';
  import { m } from '@/lib/i18n';
  import type { ProjectTemplateRow } from '@/lib/actions/project-templates';

  let {
    templates,
    value,
    onChange,
    ...control
  }: FieldControl & {
    templates: ProjectTemplateRow[] | undefined;
    /** '' = default workflow. */
    value: string;
    onChange: (templateId: string) => void;
  } = $props();

  const options = $derived([
    { value: '', label: m.projects_template_default_workflow(), workspaceName: null },
    ...(templates?.map((t) => ({ value: t.id, label: t.name, workspaceName: t.workspaceName })) ?? [
      { value: '__loading', label: m.projects_template_loading(), workspaceName: null, disabled: true },
    ]),
  ]);
  const known = $derived(templates?.some((t) => t.id === value));
</script>

<SelectMenu {...control} class="w-full" {options} value={known ? value : ''} {onChange}>
  {#snippet option({ label, workspaceName })}
    <span class="truncate">{label}</span>
    {#if workspaceName}<span class="text-xs text-muted-foreground">· {workspaceName}</span>{/if}
  {/snippet}
</SelectMenu>
