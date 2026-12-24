<!-- Create / edit dialog for an issue template. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { createTemplate, updateTemplate, type IssueTemplate } from '@/lib/actions/templates';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import type { IssuePatch } from '@/lib/issue-model';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import PropertyChips from './property-chips.svelte';
  import { templateProps } from './templates-store.svelte';

  let {
    projectId,
    template,
    open,
    onClose,
  }: {
    projectId: string;
    /** null = new template. */
    template: IssueTemplate | null;
    open: boolean;
    onClose: () => void;
  } = $props();

  const data = useProjectData();
  // Seeded once; the parent remounts the editor per template ({#key}).
  const seed = untrack(() => template);
  let name = $state(seed?.name ?? '');
  let title = $state(seed?.title ?? '');
  let description = $state(seed?.description ?? '');
  let properties = $state<IssuePatch>(seed ? templateProps(seed, data) : {});
  const form = new FormRunner();

  async function submit() {
    const input = { projectId, name, title, description, data: $state.snapshot(properties) };
    const result = await form.submit(() =>
      template ? updateTemplate({ ...input, id: template.id }) : createTemplate(input),
    );
    if (!result) return;
    toast.success(template ? m.issues_tpl_updated() : m.issues_tpl_created({ name: result.template.name }));
    onClose();
  }
</script>

<FormDialog
  {form}
  {open}
  {onClose}
  title={template ? m.issues_tpl_edit() : m.issues_tpl_new()}
  description={m.issues_tpl_description()}
  submit={template ? m.common_save() : m.issues_tpl_create()}
  onSubmit={submit}
  disabled={!name.trim()}
  class="sm:max-w-xl"
>
  <TextField
    {form}
    field="name"
    label={m.issues_tpl_name()}
    bind:value={name}
    placeholder={m.issues_tpl_name_placeholder()}
    maxlength={60}
    autofocus
  />
  <TextField
    {form}
    field="title"
    label={m.issues_tpl_title()}
    hint={m.issues_tpl_title_hint()}
    bind:value={title}
    placeholder={m.issues_tpl_title_placeholder()}
    maxlength={200}
  />
  <TextField
    {form}
    field="description"
    label={m.common_description()}
    bind:value={description}
    placeholder={m.issues_tpl_description_placeholder()}
    multiline
    rows={6}
  />
  <div class="flex flex-col gap-1.5">
    <span class="text-sm font-medium">{m.issues_tpl_default_properties()}</span>
    <PropertyChips
      value={properties}
      onChange={(patch) => (properties = { ...properties, ...patch })}
      showDueDate={false}
    />
  </div>
</FormDialog>
