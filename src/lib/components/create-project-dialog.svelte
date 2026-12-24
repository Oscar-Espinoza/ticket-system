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
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';
  import { m } from '@/lib/i18n';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  let { open, onClose, workspaceId }: { open: boolean; onClose: () => void; workspaceId?: string } = $props();

  // Several of these can be on one page.
  const uid = $props.id();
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

{#snippet problem(field: string)}
  {#if form.errors[field]}
    <p id="{uid}-{field}-error" role="alert" class="text-sm text-destructive">{form.errors[field]}</p>
  {/if}
{/snippet}

<FormDialog
  {open}
  onClose={close}
  title={workspaceId ? m.projects_ws_new_project() : m.projects_create_project_title()}
  description={workspaceId ? m.projects_ws_new_project_desc() : m.projects_create_project_desc()}
  hideDescription={!workspaceId}
  submit={m.projects_create_project_title()}
  onSubmit={submit}
  pending={form.pending}
  error={form.errors.form}
>
  <div class="flex flex-col gap-1.5">
    <Label for="{uid}-name">{m.projects_create_project_name()}</Label>
    <Input
      id="{uid}-name"
      autofocus
      bind:value={name}
      oninput={() => form.clear()}
      maxlength={100}
      placeholder={m.projects_create_project_name_placeholder()}
      aria-invalid={form.errors.name ? true : undefined}
      aria-describedby={form.errors.name ? `${uid}-name-error` : undefined}
    />
    {@render problem('name')}
  </div>
  <div class="flex flex-col gap-1.5">
    <Label for="{uid}-key">{m.projects_create_project_key()}</Label>
    <Input
      id="{uid}-key"
      value={ticketKey}
      oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
        ticketKey = event.currentTarget.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);
        // Also when the key did not change: a rejected letter must leave the field.
        event.currentTarget.value = ticketKey;
        form.clear();
      }}
      placeholder={'APP'}
      aria-invalid={form.errors.ticketKey ? true : undefined}
      aria-describedby={form.errors.ticketKey ? `${uid}-ticketKey-error ${uid}-key-hint` : `${uid}-key-hint`}
      class="font-mono"
    />
    <p id="{uid}-key-hint" class="text-sm text-muted-foreground">{m.projects_create_project_key_hint()}</p>
    {@render problem('ticketKey')}
  </div>
  <div class="flex flex-col gap-1.5">
    <Label for="{uid}-template">{m.projects_template()}</Label>
    <TemplateSelect
      id="{uid}-template"
      templates={templates.current}
      value={templateId}
      onChange={(id) => (templateId = id)}
    />
    {@render problem('templateId')}
  </div>
</FormDialog>
