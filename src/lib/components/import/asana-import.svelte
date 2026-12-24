<!-- Asana to issues: workspace, then project. Subtasks follow their parent. -->
<script lang="ts">
  import { fetchAsanaTasksAction, listAsanaProjectsAction, listAsanaWorkspacesAction } from '@/lib/actions/import';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { Label } from '@/lib/components/ui/label';
  import { m } from '@/lib/i18n';
  import type { AsanaOption } from '@/lib/import/asana';
  import type { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import TokenImport from './token-import.svelte';

  let { projectId }: { projectId: string } = $props();

  let workspaces = $state.raw<AsanaOption[]>([]);
  let workspace = $state('');
  let projects = $state.raw<AsanaOption[] | null>(null);
  let project = $state('');

  const optionsOf = (list: AsanaOption[]) => list.map(({ gid, name }) => ({ value: gid, label: name }));

  async function loadProjects(chosen: string, token: string, request: ActionRunner) {
    workspace = chosen;
    projects = null;
    project = '';
    const result = await request.run(() => listAsanaProjectsAction({ projectId, token, workspace: chosen }));
    if (result) projects = result.projects;
  }

  async function connect(token: string, request: ActionRunner) {
    const result = await request.run(() => listAsanaWorkspacesAction({ projectId, token }));
    if (!result) return;
    workspaces = result.workspaces;
    if (workspaces.length === 1) void loadProjects(workspaces[0].gid, token, request);
    return result;
  }
</script>

<TokenImport
  {projectId}
  provider="Asana"
  help={m.auth_import_asana_help()}
  helpLink={m.auth_import_asana_help_link()}
  helpHref="https://app.asana.com/0/my-apps"
  {connect}
  source={project ? (projects?.find((p) => p.gid === project)?.name ?? m.auth_import_this_project()) : null}
  fetch={(token, includeCompleted) => fetchAsanaTasksAction({ projectId, token, project, includeCompleted })}
  fetchLabel={m.auth_import_fetch_tasks()}
  noun="task"
>
  {#snippet children({ token, request, changed })}
    <div class="flex min-w-48 flex-col gap-1.5">
      <Label>{m.auth_import_workspace()}</Label>
      <SelectMenu
        class="w-56"
        options={optionsOf(workspaces)}
        value={workspace}
        onChange={(chosen) => {
          changed();
          void loadProjects(chosen, token, request);
        }}
        disabled={request.pending}
        placeholder={m.auth_import_pick_workspace()}
      />
    </div>
    <div class="flex min-w-48 flex-col gap-1.5">
      <Label>{m.common_project()}</Label>
      <SelectMenu
        class="w-64"
        options={optionsOf(projects ?? [])}
        value={project}
        onChange={(chosen) => {
          project = chosen;
          changed();
        }}
        disabled={request.pending || !projects?.length}
        placeholder={!workspace
          ? m.auth_import_pick_workspace_first()
          : projects === null
            ? m.common_loading()
            : projects.length
              ? m.auth_import_pick_project()
              : m.auth_import_no_projects()}
      />
    </div>
  {/snippet}
</TokenImport>
