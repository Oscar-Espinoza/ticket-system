<!--
  Saves a project as a template (its setup is copied on the server when saved), or edits `template`.
  Mounted only while open.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import {
    createProjectTemplate,
    updateProjectTemplate,
    type ProjectTemplateRow,
  } from '@/lib/actions/project-templates';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import Field from '@/lib/components/settings/field.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import type { TemplateSourceProject, TemplateWorkspaceOption } from './template-types';
  import { invalidateProjectTemplates } from './template-select-state.svelte.ts';

  let {
    template,
    projects = [],
    fixedProject,
    workspaces,
    defaultWorkspaceId,
    onClose,
  }: {
    template?: ProjectTemplateRow;
    /** For a new one: the projects the viewer administers. */
    projects?: TemplateSourceProject[];
    /** For a new one: this project, without a choice. */
    fixedProject?: TemplateSourceProject;
    workspaces: TemplateWorkspaceOption[];
    defaultWorkspaceId?: string | null;
    onClose: () => void;
  } = $props();

  const initial = untrack(() => {
    const workspace = template ? template.workspaceId : defaultWorkspaceId;
    return {
      name: template?.name ?? (fixedProject ? m.projects_template_name_default({ name: fixedProject.name }) : ''),
      description: template?.description ?? '',
      projectId: fixedProject?.id ?? '',
      workspaceId: workspaces.find((w) => w.id === workspace)?.id ?? null,
    };
  });
  let projectId = $state(initial.projectId);
  let name = $state(initial.name);
  let description = $state(initial.description);
  let workspaceId = $state(initial.workspaceId);
  const form = new FormRunner();

  const projectItems = untrack(() => projects).map((p) => ({
    value: p.id,
    label: `${p.ticketKey} ${p.name}`,
    project: p,
  }));
  const workspaceItems = [
    { value: null, label: m.projects_template_only_me() },
    ...untrack(() => workspaces).map((w) => ({ value: w.id, label: m.projects_template_everyone_in({ name: w.name }) })),
  ];

  async function submit() {
    const input = { name, description, workspaceId };
    const saved = await form.submit(
      () =>
        template
          ? updateProjectTemplate({ id: template.id, ...input })
          : createProjectTemplate({ projectId, ...input }),
      m.common_error_generic(),
    );
    if (!saved) return;
    invalidateProjectTemplates();
    toast.success(template ? m.projects_template_updated() : m.projects_template_saved({ name: name.trim() }));
    onClose();
  }
</script>

<FormDialog
  {form}
  {onClose}
  title={template ? m.projects_template_edit() : m.projects_template_save_as()}
  description={template ? m.projects_template_edit_desc() : m.projects_template_save_desc()}
  submit={template ? m.common_save() : m.projects_template_save()}
  onSubmit={submit}
  disabled={!name.trim() || (!template && !projectId)}
>
  {#if !template && !fixedProject}
    <Field {form} field="projectId" label={m.common_project()}>
      {#snippet children(control)}
        {#if projects.length === 0}
          <p class="text-sm text-muted-foreground">{m.projects_template_need_admin()}</p>
        {:else}
          <SelectMenu
            {...control}
            class="w-full"
            options={projectItems}
            bind:value={projectId}
            placeholder={m.projects_choose_project()}
          >
            {#snippet option({ project })}
              <span class="font-mono text-xs text-muted-foreground">{project.ticketKey}</span>
              {project.name}
            {/snippet}
          </SelectMenu>
        {/if}
      {/snippet}
    </Field>
  {/if}
  <TextField
    {form}
    field="name"
    label={m.common_name()}
    bind:value={name}
    maxlength={60}
    autofocus
    placeholder={m.projects_template_name_placeholder()}
  />
  <TextField
    {form}
    field="description"
    label={m.common_description()}
    bind:value={description}
    multiline
    maxlength={500}
    rows={2}
    placeholder={m.projects_template_description_placeholder()}
  />
  <Field {form} field="workspaceId" label={m.projects_template_available_to()}>
    {#snippet children(control)}
      <SelectMenu {...control} class="w-full" options={workspaceItems} bind:value={workspaceId} />
    {/snippet}
  </Field>
</FormDialog>
