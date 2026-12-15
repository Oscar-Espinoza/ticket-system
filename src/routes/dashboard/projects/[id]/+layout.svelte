<!--
  Project frame: project
  data + display options for every page below, live updates, the header
  (name, key chip, favorite star) and the project tabs. Data and the
  membership check come from +layout.server.ts.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import ProjectLoading from '@/lib/components/app-shell/project-loading.svelte';
  import { useNavigationLoading } from '@/lib/components/app-shell/navigation-loading.svelte';
  import DisplayOptionsProvider from '@/lib/components/issues/display-options-provider.svelte';
  import FavoriteButton from '@/lib/components/navigation/favorite-button.svelte';
  import ProjectDataProvider from '@/lib/components/project/project-data-provider.svelte';
  import { page } from '$app/state';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Refresh from '@lucide/svelte/icons/refresh-cw';
  import { cycleStatus, cycleName, formatCycleRange, daysLeft } from '@/lib/cycle-utils';
  import { projectHref } from '@/lib/components/app-shell/routes';
  import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, DropdownMenuItem } from '@/lib/components/ui/dropdown-menu';
  import LiveUpdates from '@/lib/components/project/slots/live-updates.svelte';

  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();

  const cycle = $derived(data.projectData.cycles.find(c => cycleStatus(c) === 'current'));
  const project = $derived(data.projectData.project);
  const section = $derived(page.url.pathname.split('/')[4]);
  const heading = $derived(section === 'epics' ? m.projects_epics() : section === 'cycles' ? m.projects_cycles() : null);
  const loading = useNavigationLoading();
</script>

<svelte:head>
  <!-- generateMetadata: pages below override it with their own title. -->
  <title>{m.issues_project_page_title({ name: project.name })}</title>
</svelte:head>

<!-- Remount per project (state, providers, star). -->
{#key project.id}
  <ProjectDataProvider value={data.projectData}>
    <DisplayOptionsProvider>
      <LiveUpdates projectId={project.id} />
      <div class="flex min-h-full flex-col">
        {#if !(section === 'cycles' && page.url.pathname.split('/')[5])}
        <div class="mb-7">
          <div class="flex items-center gap-2">
            <h1 class="work-title min-w-0 truncate">{heading ?? project.name}</h1>
            <DropdownMenu>
              <DropdownMenuTrigger aria-label={m.editor_nav_projects()} class="rounded p-1 text-muted-foreground hover:bg-muted"><ChevronDown size={19} /></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {#each data.projects as item (item.id)}
                  <DropdownMenuItem>
                    {#snippet child({ props })}<a {...props} href={projectHref(item.id)}>{item.name}</a>{/snippet}
                  </DropdownMenuItem>
                {/each}
                <DropdownMenuItem>
                  {#snippet child({ props })}<a {...props} href="/dashboard">{m.editor_nav_projects()}</a>{/snippet}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <FavoriteButton targetType="project" targetId={project.id} />
          </div>
          {#if heading}
            <a class="mt-2 inline-block font-medium text-sub hover:text-primary" href={projectHref(project.id)}>{project.name}</a>
          {:else if cycle}
            <a class="mt-2 flex w-fit flex-wrap items-center gap-2 text-xs font-medium text-sub hover:text-primary sm:text-sm" href={projectHref(project.id, 'cycles/' + cycle.id)}>
              <Refresh size={14} /> {cycleName(cycle)} <span>/</span> {formatCycleRange(cycle)} · {m.projects_cycle_days_left({ count: daysLeft(cycle) })}
            </a>
          {:else}
            <p class="mt-2 truncate text-sub">{project.description || project.ticketKey}</p>
          {/if}
        </div>
        {/if}
        {#if loading.project}
          <ProjectLoading />
        {/if}
        <!-- Kept mounted (hidden) while the skeleton shows, so a cancelled navigation loses nothing. -->
        <div class={loading.project ? 'hidden' : 'contents'}>
          {@render children()}
        </div>
      </div>
    </DisplayOptionsProvider>
  </ProjectDataProvider>
{/key}
