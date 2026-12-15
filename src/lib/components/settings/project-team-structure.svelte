<script lang="ts">
  import { page } from '$app/state';
  import { workspaceRoleAllows } from '@/lib/workspace-types';
  import Next from '@/lib/components/settings/next-step.svelte';
  import { m } from '@/lib/i18n';
  import ProjectParentForm from './project-parent-form.svelte';
  import ProjectVisibilityForm from './project-visibility-form.svelte';
  import type { ProjectGeneralFormProps } from './project-general-types';

  let props: ProjectGeneralFormProps = $props();
</script>

<section class="flex flex-col gap-6">
  <div>
    <h2 class="text-base font-medium">{m.settings_project_team_structure()}</h2>
    <p class="mt-1 text-sm text-muted-foreground">
      {#if props.workspaceName}
        {@const parts = m
          .settings_project_team_structure_desc({ workspace: '\u0000' })
          .split('\u0000')}
        {parts[0]}<span class="text-foreground">{props.workspaceName}</span>{parts[1]}
      {:else}
        {m.settings_project_team_structure_none()}
        {m.common_ws_add_admin()}
        {#each page.data.shellIdentity?.workspaces ?? [] as workspace (workspace.id)}
          {#if workspaceRoleAllows(workspace.role, 'admin')}
            <Next href="/dashboard/workspaces/{workspace.slug}#workspace-projects" label={workspace.name} />
          {:else}
            <Next href="/dashboard/workspaces/{workspace.slug}#workspace-members" label={workspace.name + ' · ' + m.common_find_ws_admin()} />
          {/if}
        {:else}
          <Next href="/dashboard#projects" label={m.common_open_project()} />
        {/each}
      {/if}
    </p>
  </div>
  {#if props.workspaceId}
    {#if props.parentOptions.length || props.parentId}
      <ProjectParentForm {...props} />
    {/if}
    <ProjectVisibilityForm {...props} />
  {/if}
</section>
