<!--
  "New project": name, key and an optional template. With `workspaceId` the
  project is created inside that workspace and opened.
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { toast } from 'svelte-sonner';

  import { createProject } from '@/lib/actions/projects';
  import { createWorkspaceProject } from '@/lib/actions/workspaces';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import TemplateSelect, { useProjectTemplates } from '@/lib/components/project-templates/template-select.svelte';
  import Field from '@/lib/components/settings/field.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { m } from '@/lib/i18n';
  import { cleanProjectKey } from '@/lib/project-key';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  let { open, onClose, workspaceId }: { open: boolean; onClose: () => void; workspaceId?: string } = $props();

  const form = new FormRunner();
  const templates = useProjectTemplates(() => open);
  let name = $state('');
  let ticketKey = $state('');
  let templateId = $state('');

  function close() {
    name = '';
    ticketKey = '';
    templateId = '';
    form.clear();
    onClose();
  }

  async function submit() {
    const input = { name, ticketKey, templateId };
    const created = await form.submit(() =>
      workspaceId ? createWorkspaceProject({ workspaceId, ...input }) : createProject(input),
    );
    if (!created) return;
    toast.success(m.projects_create_project_created());
    close();
    if (workspaceId) void goto(`/dashboard/projects/${created.projectId}`);
  }
</script>

<FormDialog
  {form}
  {open}
  onClose={close}
  title={workspaceId ? m.projects_ws_new_project() : m.projects_create_project_title()}
  description={workspaceId ? m.projects_ws_new_project_desc() : m.projects_create_project_desc()}
  hideDescription={!workspaceId}
  submit={m.projects_create_project_title()}
  onSubmit={submit}
>
  <TextField
    {form}
    field="name"
    label={m.projects_create_project_name()}
    bind:value={name}
    autofocus
    maxlength={100}
    placeholder={m.projects_create_project_name_placeholder()}
  />
  <TextField
    {form}
    field="ticketKey"
    label={m.projects_create_project_key()}
    hint={m.projects_create_project_key_hint()}
    bind:value={() => ticketKey, (typed) => (ticketKey = cleanProjectKey(typed))}
    placeholder={'APP'}
    class="font-mono"
  />
  <Field {form} field="templateId" label={m.projects_template()}>
    {#snippet children(control)}
      <TemplateSelect
        {...control}
        templates={templates.current}
        value={templateId}
        onChange={(id) => (templateId = id)}
      />
    {/snippet}
  </Field>
</FormDialog>
