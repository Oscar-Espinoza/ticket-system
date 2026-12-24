<!-- Create a project inside the workspace. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { goto } from '$app/navigation';
  import { toast } from 'svelte-sonner';

  import { createWorkspaceProject } from '@/lib/actions/workspaces';
  import TemplateSelect, { useProjectTemplates } from '@/lib/components/project-templates/template-select.svelte';
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';

  let {
    open,
    onClose,
    workspaceId,
  }: {
    open: boolean;
    onClose: () => void;
    workspaceId: string;
  } = $props();

  let name = $state('');
  let ticketKey = $state('');
  let templateId = $state('');
  const templates = useProjectTemplates(() => open);
  let errors = $state<{ name?: string; ticketKey?: string; server?: string }>({});
  const request = new ActionRunner();

  function close() {
    name = '';
    ticketKey = '';
    templateId = '';
    errors = {};
    onClose();
  }

  async function submit() {
    const result = await request.run(
      () => createWorkspaceProject({
        workspaceId,
        name,
        ticketKey,
        templateId: templateId || undefined,
      }),
      (failure) => {
        const field = failure.field === 'name' || failure.field === 'ticketKey' ? failure.field : 'server';
        errors = { [field]: failure.error };
      },
    );
    if (!result) return;
    toast.success(m.projects_create_project_created());
    close();
    if (result.projectId) void goto(`/dashboard/projects/${result.projectId}`);
  }
</script>

<FormDialog
  {open}
  onClose={close}
  title={m.projects_ws_new_project()}
  description={m.projects_ws_new_project_desc()}
  submit={m.projects_create_project_title()}
  onSubmit={submit}
  pending={request.pending}
  disabled={!name.trim() || ticketKey.length < 2}
  error={errors.server}
>
  <div class="flex flex-col gap-1.5">
    <Label for="ws-project-name">{m.projects_create_project_name()}</Label>
    <Input
      id="ws-project-name"
      autofocus
      bind:value={() => name, (v) => {
        name = v;
        errors = {};
      }}
      maxlength={100}
      placeholder={m.projects_ws_project_name_placeholder()}
      aria-invalid={errors.name ? true : undefined}
    />
    {#if errors.name}<p class="text-sm text-destructive">{errors.name}</p>{/if}
  </div>
  <div class="flex flex-col gap-1.5">
    <Label for="ws-project-key">{m.projects_create_project_key()}</Label>
    <Input
      id="ws-project-key"
      value={ticketKey}
      oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
        ticketKey = event.currentTarget.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);
        errors = {};
        // Controlled: write the result back even when the
        // state did not change (a rejected keystroke leaves ticketKey as is).
        event.currentTarget.value = ticketKey;
      }}
      placeholder={'MOB'}
      aria-invalid={errors.ticketKey ? true : undefined}
      aria-describedby="ws-project-key-hint"
      class="font-mono"
    />
    <p id="ws-project-key-hint" class="text-sm text-muted-foreground">
      {m.projects_create_project_key_hint()}
    </p>
    {#if errors.ticketKey}<p class="text-sm text-destructive">{errors.ticketKey}</p>{/if}
  </div>
  <div class="flex flex-col gap-1.5">
    <Label for="ws-project-template">{m.projects_template()}</Label>
    <TemplateSelect
      id="ws-project-template"
      templates={templates.current}
      value={templateId}
      onChange={(id) => (templateId = id)}
    />
  </div>
</FormDialog>
