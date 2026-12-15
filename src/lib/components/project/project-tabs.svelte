<script lang="ts">
  import { page } from '$app/state';
  import type { Snippet } from 'svelte';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import { m } from '@/lib/i18n';
  import { projectHref, PROJECT_SECTIONS, TOP_LEVEL_PAGES } from '@/lib/components/app-shell/routes';
  import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/lib/components/ui/dropdown-menu';

  let { projectId, inboxBadge }: { projectId?: string; inboxBadge?: Snippet } = $props();
  const path = $derived(page.url.pathname);
  const links = $derived(projectId ? PROJECT_SECTIONS.map(({ segment, label }) => ({
    segment, href: projectHref(projectId!, segment === 'members' ? 'settings/members' : segment), label,
  })) : []);
  const global = $derived(TOP_LEVEL_PAGES.map(item => ({ segment: item.segment, href: '/dashboard/' + item.segment, label: item.label })));
  const home = $derived({ segment: 'projects', href: '/dashboard', label: m.editor_nav_projects() });
  const primary = $derived([
    ...(projectId ? links.filter(link => ['', 'cycles', 'epics'].includes(link.segment))
      : [home, ...global.filter(link => ['my-issues', 'views'].includes(link.segment))]),
    ...global.filter(link => link.segment === 'inbox'),
  ]);
  const more = $derived([...links, home, ...global].filter(l => !primary.includes(l)));
</script>

<nav aria-label={m.projects_tabs_nav()} data-project-tabs class="hidden h-full items-center gap-6 md:flex xl:gap-8">
  {#each primary as link (link.href)}
    {@const active = path === link.href || (link.href !== '/dashboard' && path.startsWith(link.href + '/') && (link.segment !== '' || path.startsWith(link.href + '/issues/')))}
    <a href={link.href} aria-current={active ? 'page' : undefined}>
      {link.label}
      {#if link.href === '/dashboard/inbox'}{@render inboxBadge?.()}{/if}
    </a>
  {/each}
  <DropdownMenu>
    <DropdownMenuTrigger class="rounded-md p-1 text-sub hover:bg-muted" aria-label={m.projects_tabs_more()}><Ellipsis size={19} /></DropdownMenuTrigger>
    <DropdownMenuContent align="start" class="w-52">
      {#each more as link (link.href)}
        {#if link === home}<DropdownMenuSeparator />{/if}
        <DropdownMenuItem>
          {#snippet child({ props })}<a {...props} href={link.href}>{link.label}</a>{/snippet}
        </DropdownMenuItem>
      {/each}
    </DropdownMenuContent>
  </DropdownMenu>
</nav>

<style>
  nav::before { content:''; height:20px; border-left:1px solid var(--border); margin-right:10px; }
  nav > a { display:flex; position:relative; align-items:center; gap:8px; height:100%; font-weight:600; color:var(--sub); white-space:nowrap; }
  nav > a:hover, nav > a[aria-current] { color:var(--foreground); }
  nav > a[aria-current]::after { content:''; position:absolute; inset:auto -2px -1px; height:3px; background:var(--primary); border-radius:4px 4px 0 0; }
</style>
