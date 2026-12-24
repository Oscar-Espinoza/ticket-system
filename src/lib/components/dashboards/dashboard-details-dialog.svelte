<!-- Create a dashboard (name, scope, description) or rename `dashboard`. Mounted only while open. -->
<script lang="ts">
  import { goto } from '$app/navigation';

  import { createDashboard, updateDashboard } from '@/lib/actions/dashboards';
  import { m } from '@/lib/i18n';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import Field from '@/lib/components/settings/field.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { dashboardHref } from '@/lib/widget-model';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  let {
    dashboard,
    projects = [],
    onClose,
  }: {
    dashboard?: { id: string; name: string; description: string | null };
    /** For a new one: the projects it can belong to. */
    projects?: { id: string; name: string }[];
    onClose: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let name = $state(dashboard?.name ?? '');
  // svelte-ignore state_referenced_locally
  let description = $state(dashboard?.description ?? '');
  let scope = $state<string | null>(null);
  const form = new FormRunner();

  const scopeItems = $derived([
    { value: null, label: m.editor_dash_scope_personal() },
    ...projects.map((p) => ({ value: p.id, label: p.name })),
  ]);

  async function submit() {
    const result = await form.submit(() =>
      dashboard
        ? updateDashboard({ id: dashboard.id, name, description })
        : createDashboard({ name, description, projectId: scope }),
    );
    if (!result) return;
    onClose();
    if (!dashboard) await goto(dashboardHref(result.id));
  }
</script>

<FormDialog
  {form}
  {onClose}
  title={dashboard ? m.editor_dash_rename_title() : m.editor_dash_new_title()}
  description={dashboard ? undefined : m.editor_dash_intro()}
  submit={dashboard ? m.common_save() : m.editor_dash_create()}
  onSubmit={submit}
  disabled={!name.trim()}
>
  <TextField
    {form}
    field="name"
    label={m.common_name()}
    bind:value={name}
    maxlength={80}
    autofocus
    required
    placeholder={m.editor_dash_name_placeholder()}
  />
  {#if !dashboard}
    <Field label={m.editor_field_scope()}>
      {#snippet children(control)}
        <SelectMenu {...control} class="w-full" options={scopeItems} bind:value={scope} />
      {/snippet}
    </Field>
  {/if}
  <TextField
    {form}
    field="description"
    label={m.common_description()}
    bind:value={description}
    multiline
    maxlength={500}
    rows={2}
    placeholder={m.common_optional()}
  />
</FormDialog>
