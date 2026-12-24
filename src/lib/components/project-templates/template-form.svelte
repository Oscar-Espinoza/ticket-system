<script lang="ts">
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import {
    createProjectTemplate,
    updateProjectTemplate,
    type ProjectTemplateRow,
  } from '@/lib/actions/project-templates';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/lib/components/ui/dialog';
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';
  import { Textarea } from '@/lib/components/ui/textarea';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import type { TemplateSourceProject, TemplateWorkspaceOption } from './template-types';
  import { invalidateProjectTemplates } from './template-select-state.svelte.ts';

  type Errors = Partial<
    Record<'name' | 'description' | 'workspaceId' | 'projectId' | 'server', string>
  >;

  let {
    template,
    projects = [],
    fixedProject,
    workspaces,
    defaultWorkspaceId,
    onDone,
    onCancel,
  }: {
    template?: ProjectTemplateRow;
    projects?: TemplateSourceProject[];
    fixedProject?: TemplateSourceProject;
    workspaces: TemplateWorkspaceOption[];
    defaultWorkspaceId?: string | null;
    onDone: (saved: ProjectTemplateRow | undefined) => void;
    onCancel: () => void;
  } = $props();

  // Initial values are read once: the parent remounts this form per open.
  const initial = untrack(() => {
    const initialWorkspace = template ? template.workspaceId : (defaultWorkspaceId ?? null);
    return {
      editing: !!template,
      projectId: fixedProject?.id ?? '',
      name: template?.name ?? (fixedProject ? m.projects_template_name_default({ name: fixedProject.name }) : ''),
      description: template?.description ?? '',
      workspaceId:
        initialWorkspace && workspaces.some((w) => w.id === initialWorkspace)
          ? initialWorkspace
          : null,
    };
  });
  const editing = initial.editing;
  let projectId = $state(initial.projectId);
  let name = $state(initial.name);
  let description = $state(initial.description);
  let workspaceId = $state(initial.workspaceId);
  let errors = $state<Errors>({});
  const request = new ActionRunner();
  // Svelte's autofocus only works when nothing has focus; focus on mount instead.
  const focusOnMount = (node: HTMLElement) => node.focus();

  const projectItems = untrack(() => projects).map((p) => ({
    value: p.id,
    label: `${p.ticketKey} ${p.name}`,
    project: p,
  }));
  const workspaceItems = [
    { value: null, label: m.projects_template_only_me() },
    ...untrack(() => workspaces).map((w) => ({ value: w.id, label: m.projects_template_everyone_in({ name: w.name }) })),
  ];

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const result = await request.run(
      () =>
        template
          ? updateProjectTemplate({ id: template.id, name, description, workspaceId })
          : createProjectTemplate({ projectId, name, description, workspaceId }),
      (failure) => (errors = { [failure.field ?? 'server']: failure.error }),
      m.common_error_generic(),
    );
    if (!result) return;
    invalidateProjectTemplates();
    toast.success(editing ? m.projects_template_updated() : m.projects_template_saved({ name: name.trim() }));
    onDone(result.template);
  }
</script>

<form onsubmit={submit} class="flex flex-col gap-4" novalidate>
  <DialogHeader>
    <DialogTitle>{editing ? m.projects_template_edit() : m.projects_template_save_as()}</DialogTitle>
    <DialogDescription>
      {editing ? m.projects_template_edit_desc() : m.projects_template_save_desc()}
    </DialogDescription>
  </DialogHeader>

  {#if !editing && !fixedProject}
    <div class="flex flex-col gap-1.5">
      <Label for="template-project">{m.common_project()}</Label>
      {#if projects.length === 0}
        <p class="text-sm text-muted-foreground">
          {m.projects_template_need_admin()}
        </p>
      {:else}
        <SelectMenu
          id="template-project"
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
      {#if errors.projectId}<p class="text-sm text-destructive">{errors.projectId}</p>{/if}
    </div>
  {/if}

  <div class="flex flex-col gap-1.5">
    <Label for="template-name">{m.common_name()}</Label>
    <Input
      id="template-name"
      bind:value={name}
      maxlength={60}
      {@attach focusOnMount}
      placeholder={m.projects_template_name_placeholder()}
      aria-invalid={errors.name ? true : undefined}
    />
    {#if errors.name}<p class="text-sm text-destructive">{errors.name}</p>{/if}
  </div>

  <div class="flex flex-col gap-1.5">
    <Label for="template-description">{m.common_description()}</Label>
    <Textarea
      id="template-description"
      bind:value={description}
      maxlength={500}
      rows={2}
      placeholder={m.projects_template_description_placeholder()}
    />
    {#if errors.description}<p class="text-sm text-destructive">{errors.description}</p>{/if}
  </div>

  <div class="flex flex-col gap-1.5">
    <Label for="template-share">{m.projects_template_available_to()}</Label>
    <SelectMenu id="template-share" class="w-full" options={workspaceItems} bind:value={workspaceId} />
    {#if errors.workspaceId}<p class="text-sm text-destructive">{errors.workspaceId}</p>{/if}
  </div>

  {#if errors.server}
    <p role="alert" class="text-sm text-destructive">
      {errors.server}
    </p>
  {/if}

  <DialogFooter>
    <Button type="button" variant="outline" onclick={onCancel}>{m.common_cancel()}</Button>
    <Button type="submit" pending={request.pending} disabled={!name.trim() || (!editing && !projectId)}>
      {editing ? m.common_save() : m.projects_template_save()}
    </Button>
  </DialogFooter>
</form>
