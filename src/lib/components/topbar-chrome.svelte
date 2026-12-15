<!--
  Topbar right side: palette trigger, the command palette, the `?` overlay, the
  palette-owned create-project dialog and the global shortcuts (⌘K, /, ?, g…, c).
 The app-wide <Toaster> lives in the
  root layout (src/routes/+layout.svelte), so it is not rendered here.
-->
<script module lang="ts">
  export interface TopbarProject {
    id: string;
    name: string;
  }

  // Linear-style "g then x" navigation. Second keys and their destinations.
  const GO_TO: { key: string; label: string; href: string }[] = [
    { key: 'i', get label() { return m.common_inbox(); }, href: '/dashboard/inbox' },
    { key: 'm', get label() { return m.editor_nav_my_issues(); }, href: '/dashboard/my-issues' },
    { key: 'v', get label() { return m.editor_nav_views(); }, href: '/dashboard/views' },
    { key: 'd', get label() { return m.editor_nav_drafts(); }, href: '/dashboard/drafts' },
    { key: 's', get label() { return m.common_settings(); }, href: '/dashboard/settings' },
    { key: 'p', get label() { return m.editor_nav_projects(); }, href: '/dashboard' },
  ];
  const SEQUENCE_MS = 1000;

  const PROJECT_GO_TO = [
    { segment: '', get label() { return m.editor_nav_issues(); } },
    { segment: 'triage', get label() { return m.editor_nav_triage(); } },
    { segment: 'cycles', get label() { return m.editor_nav_cycles(); } },
    { segment: 'epics', get label() { return m.editor_nav_epics(); } },
    { segment: 'settings/members', get label() { return m.common_members(); } },
    { segment: 'settings', get label() { return m.common_settings(); } },
  ];
</script>

<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import MoonIcon from '@lucide/svelte/icons/moon';
  import SunIcon from '@lucide/svelte/icons/sun';
  import SearchIcon from '@lucide/svelte/icons/search';
  import { createSubscriber } from 'svelte/reactivity';

  import { m } from '@/lib/i18n';
  import { projectHref } from '@/lib/components/app-shell/routes';
  import {
    CREATE_PARAM,
    hasIssueCreator,
    subscribeIssueCreator,
  } from '@/lib/components/productivity/new-issue-bus.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { registerHotkeys } from '@/lib/svelte/hotkeys.svelte';
  import { isAppHydrated, markAppHydrated } from '@/lib/svelte/hydration';
  import type { PaletteCommand } from '@/lib/svelte/palette-commands.svelte';
  import { useTheme } from '@/lib/svelte/theme.svelte';
  import { useLogout } from '@/lib/svelte/use-logout.svelte';

  let { projects }: { projects: TopbarProject[] } = $props();

  const theme = useTheme();
  const logout = useLogout();

  let triggerRef = $state<HTMLElement | null>(null);
  let paletteOpenRef = false;
  let paletteOpen = $state(false);
  let overlayOpen = $state(false);
  let createOpen = $state(false);

  // Server values (isMac = false, no issue creator)
  // during SSR and hydration; the browser values from then on, so the kbd hint
  // flips ⌘K/CtrlK without a hydration mismatch.
  let hydrated = $state(isAppHydrated());
  $effect(() => {
    hydrated = true;
    markAppHydrated();
  });
  const isMac = $derived(hydrated && /Mac|iPhone|iPad/.test(navigator.userAgent));

  const trackIssueCreator = createSubscriber((update) => subscribeIssueCreator(update));
  const issueCreator = $derived.by(() => {
    if (!hydrated) return false;
    trackIssueCreator();
    return hasIssueCreator();
  });

  // CommandDialog has no DialogTrigger, so the dialog would restore focus to <body>.
  function handlePaletteOpenChange(next: boolean) {
    paletteOpenRef = next;
    paletteOpen = next;
    if (!next) {
      setTimeout(() => {
        // A command may have opened another dialog; it owns focus then.
        if (!document.querySelector('[role="dialog"][data-state="open"]')) {
          triggerRef?.focus();
        }
      }, 0);
    }
  }

  // `g` arms a one-shot capture listener: capture on window runs before the
  // registry's bubble listener, and preventDefault() makes the registry skip
  // the second key, so list-scoped single keys (e.g. `m`) don't also fire.
  $effect(() => {
    let disarm: (() => void) | null = null;
    const arm = () => {
      disarm?.();
      const timer = window.setTimeout(() => disarm?.(), SEQUENCE_MS);
      const onKey = (event: KeyboardEvent) => {
        if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
        disarm?.();
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const target = GO_TO.find((t) => t.key === event.key.toLowerCase());
        if (!target) return;
        event.preventDefault();
        event.stopPropagation();
        void goto(target.href);
      };
      window.addEventListener('keydown', onKey, { capture: true });
      disarm = () => {
        window.clearTimeout(timer);
        window.removeEventListener('keydown', onKey, { capture: true });
        disarm = null;
      };
    };
    const unregister = registerHotkeys([
      { key: 'g', description: m.editor_hotkey_go_to_arm(), scope: 'Navigation', handler: arm },
      ...GO_TO.map((t) => ({
        key: `G ${t.key.toUpperCase()}`,
        description: m.editor_palette_go_to({ page: t.label.toLowerCase() }),
        scope: 'Navigation',
        passive: true,
      })),
    ]);
    return () => {
      disarm?.();
      unregister();
    };
  });

  // Registered once: handlers only touch plain refs and state setters.
  $effect(() =>
    registerHotkeys([
      {
        mod: true,
        key: 'k',
        description: m.editor_hotkey_open_palette(),
        allowInInput: true,
        handler: () => {
          triggerRef?.focus();
          handlePaletteOpenChange(!paletteOpenRef);
        },
      },
      {
        key: '/',
        description: m.editor_hotkey_focus_search(),
        handler: () => {
          triggerRef?.focus();
          handlePaletteOpenChange(true);
        },
      },
      {
        key: '?',
        description: m.editor_hotkey_show_shortcuts(),
        handler: () => (overlayOpen = !overlayOpen),
      },
    ]),
  );

  const currentProjectId = $derived.by(() => {
    const segments = page.url.pathname.split('/').filter(Boolean);
    return segments[0] === 'dashboard' && segments[1] === 'projects' ? segments[2] : undefined;
  });
  const currentProject = $derived(currentProjectId ? projects.find((p) => p.id === currentProjectId) : undefined);

  // `c` creates a project outside projects. Inside one it creates an issue: the
  // page's new-issue dialog registers its own `c` (new-issue-bus); pages without
  // one hand off to the issues page, which opens the dialog for `?create=1`.
  $effect(() => {
    const projectId = currentProjectId;
    if (projectId && issueCreator) return;
    return registerHotkeys([
      projectId
        ? {
            key: 'c',
            scope: 'Issues',
            description: m.editor_hotkey_create_issue(),
            handler: () => void goto(`${projectHref(projectId)}?${CREATE_PARAM}=1`),
          }
        : { key: 'c', description: m.editor_hotkey_create_project(), handler: () => (createOpen = true) },
    ]);
  });

  const dark = $derived(theme.resolvedTheme === 'dark');

  const commands = $derived<PaletteCommand[]>([
    ...projects.map((project) => ({
      id: `go-${project.id}`,
      label: project.name,
      section: m.editor_palette_section_projects(),
      keywords: ['project', 'go to'],
      run: () => void goto(`/dashboard/projects/${project.id}`),
    })),
    ...GO_TO.map((t) => ({
      id: `goto-${t.key}`,
      label: m.editor_palette_go_to({ page: t.label.toLowerCase() }),
      section: m.editor_palette_section_navigation(),
      keywords: ['go to', 'navigate', t.label.toLowerCase()],
      run: () => void goto(t.href),
    })),
    {
      id: 'goto-search',
      label: m.editor_palette_go_to_search(),
      section: m.editor_palette_section_navigation(),
      keywords: ['find', 'full-text'],
      run: () => void goto('/dashboard/search'),
    },
    {
      id: 'goto-appearance',
      label: m.editor_palette_appearance_settings(),
      section: m.editor_palette_section_navigation(),
      keywords: ['theme', 'density', 'compact'],
      run: () => void goto('/dashboard/settings/appearance'),
    },
    ...(currentProject
      ? PROJECT_GO_TO.map((target) => ({
          id: `project-${target.segment || 'issues'}-${currentProject.id}`,
          label: `${target.label} — ${currentProject.name}`,
          section: m.editor_palette_section_current_project(),
          keywords: ['project', target.label.toLowerCase()],
          run: () => void goto(projectHref(currentProject.id, target.segment)),
        }))
      : []),
    {
      id: 'new-project',
      label: m.editor_palette_new_project(),
      section: m.editor_palette_section_actions(),
      keywords: ['create'],
      run: () => (createOpen = true),
    },
    {
      id: 'toggle-theme',
      label: dark ? m.editor_palette_switch_to_light() : m.editor_palette_switch_to_dark(),
      section: m.editor_palette_section_actions(),
      keywords: ['theme', 'dark', 'light'],
      run: () => theme.setTheme(dark ? 'light' : 'dark'),
    },
    {
      id: 'logout',
      label: m.editor_shell_log_out(),
      section: m.editor_palette_section_actions(),
      keywords: ['sign out'],
      run: () => {
        void logout.logout();
      },
    },
  ]);
</script>

<Button
  bind:ref={triggerRef}
  variant="outline"
  size="sm"
  aria-label={m.editor_shell_open_palette()}
  onclick={() => handlePaletteOpenChange(true)}
  class="h-8 w-8 gap-2 border-transparent bg-transparent p-0 text-sub lg:w-48 lg:justify-start lg:border-border lg:bg-card lg:px-3"
>
  <SearchIcon />
  <span class="hidden lg:inline">{m.common_search()}</span>
  <kbd
    class="pointer-events-none ml-auto hidden h-5 lg:inline-flex select-none items-center rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground"
  >
    {isMac ? '⌘' : 'Ctrl'}K
  </kbd>
</Button>

<!--
  Spacer: the former in-flow Toaster <section> took a slot in the topbar's `gap-2` row and pushed the trigger 8px
  in from the edge. The Toaster now lives in the root layout.
-->
<Button variant="ghost" size="icon" aria-label={dark ? m.editor_shell_light_mode() : m.editor_shell_dark_mode()}
  onclick={() => theme.setTheme(dark ? 'light' : 'dark')}>
  {#if dark}<SunIcon />{:else}<MoonIcon />{/if}
</Button>

{#if paletteOpen}
  {#await import('@/lib/components/command-palette/command-palette.svelte') then { default: CommandPalette }}
    <CommandPalette open={paletteOpen} onOpenChange={handlePaletteOpenChange} {commands} />
  {/await}
{/if}
{#if overlayOpen}
  {#await import('@/lib/components/hotkey-overlay.svelte') then { default: HotkeyOverlay }}
    <HotkeyOverlay open={overlayOpen} onOpenChange={(next) => (overlayOpen = next)} />
  {/await}
{/if}
{#if createOpen}
  {#await import('@/lib/components/create-project-dialog.svelte') then { default: CreateProjectDialog }}
    <CreateProjectDialog open={createOpen} onOpenChange={(next) => (createOpen = next)} hideTrigger />
  {/await}
{/if}
