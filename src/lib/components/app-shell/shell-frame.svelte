<!-- Persistent masthead. The full project tree, workspace actions and favorites live in the navigation sheet. -->
<script module lang="ts">
  import type { Snippet } from 'svelte';
  import type { SidebarProject } from './sidebar-types';

  export type ShellProject = SidebarProject;

  export interface ShellFrameProps {
    projects: ShellProject[];
    sidebarFooter?: Snippet;
    topbarRight?: Snippet;
    /** Slot nodes filled by AppShell (see ./slots). */
    inboxBadge?: Snippet;
    favorites?: Snippet;
    workspaces?: Snippet;
    children?: Snippet;
  }

</script>

<script lang="ts">
  import { workspaceRoleAllows } from '@/lib/workspace-types';
  import { page } from '$app/state';
  import { afterNavigate } from '$app/navigation';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Menu from '@lucide/svelte/icons/menu';
  import Settings from '@lucide/svelte/icons/settings';
  import PaintRoller from '@lucide/svelte/icons/paint-roller';
  import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/lib/components/ui/sheet';
  import { Button } from '@/lib/components/ui/button';
  import { defaults, parseBrand, fallbackName } from '@/lib/branding';
  import { readDensity } from '@/lib/density';
  import { m } from '@/lib/i18n';
  import ProjectTabs from '@/lib/components/project/project-tabs.svelte';
  import { currentWorkspace } from './workspace';
  import BrandMark from './brand-mark.svelte';
  import { TOP_LEVEL_PAGES, PROJECT_SECTIONS, projectHref } from './routes';
  import SidebarLink from './sidebar-link.svelte';
  import SidebarProjects from './sidebar-projects.svelte';

  let { projects, sidebarFooter, topbarRight, inboxBadge, favorites, workspaces, children }: ShellFrameProps = $props();
  const path = $derived(page.url.pathname);
  const workspace = $derived(currentWorkspace(page.data, page.params, path));
  const brand = $derived(parseBrand(workspace?.branding) ?? defaults);
  const project = $derived(projects.find(p => p.id === page.params.id && path.startsWith("/dashboard/projects/")));
  const brandHref = $derived(workspace && workspaceRoleAllows(workspace.role, 'admin') ? '/dashboard/settings/branding/' + workspace.slug : null);
  let open = $state(false);
  afterNavigate(() => open = false);
  $effect(() => {
    if (readDensity() === 'compact') document.documentElement.dataset.density = 'compact';
  });
</script>

<div class="min-h-dvh bg-background">
  <header data-app-topbar class="work-bar">
    <Sheet bind:open>
      <SheetTrigger class="flex min-w-0 items-center gap-2 rounded-md text-left">
        <BrandMark {brand} />
        <span class="max-w-[min(36vw,200px)] truncate font-heading text-[22px] font-bold tracking-[-.05em]">
          {brand.name || workspace?.name || fallbackName}
        </span>
        <ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
      </SheetTrigger>
      <SheetContent side="left" class="overflow-y-auto p-4">
        <SheetTitle class="flex items-center gap-2"><BrandMark {brand} />{brand.name || workspace?.name || fallbackName}</SheetTitle>
        <nav aria-label={m.editor_shell_primary_nav()} id="app-sidebar" data-app-sidebar class="space-y-1">
          <SidebarLink href="/dashboard" exact label={m.editor_nav_projects()} />
          {#if brandHref}
            <SidebarLink href={brandHref} label={m.settings_brand_title()}>
              {#snippet icon()}<PaintRoller />{/snippet}
            </SidebarLink>
          {/if}
          {#if project}
            <h2 class="mt-4 truncate px-2 font-bold">{project.name}</h2>
            {#each PROJECT_SECTIONS as section (section.segment)}
              <SidebarLink exact href={projectHref(project.id, section.segment === 'members' ? 'settings/members' : section.segment)} label={section.label} />
            {/each}
          {/if}
          <div class="my-3 border-t"></div>
          {#each TOP_LEVEL_PAGES as item (item.segment)}
            <SidebarLink href={'/dashboard/' + item.segment} label={item.label} />
          {/each}
          <SidebarLink href="/dashboard/settings" label={m.common_settings()} />
          {@render favorites?.()}
          {@render workspaces?.()}
          <SidebarProjects {projects} />
        </nav>
      </SheetContent>
    </Sheet>

    <ProjectTabs projectId={project?.id} {inboxBadge} />
    <div class="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
      {@render topbarRight?.()}
      <Button href={brandHref ?? '/dashboard/settings'} aria-label={m.common_settings()} variant="ghost" size="icon" class="hidden md:flex"><Settings /></Button>
      <div class="account-trigger">{@render sidebarFooter?.()}</div>
      <Button variant="ghost" size="icon" class="md:hidden" aria-label={m.editor_shell_primary_nav()} aria-expanded={open} onclick={() => open = true}><Menu /></Button>
    </div>
  </header>
  <main data-app-main>{@render children?.()}</main>
</div>
