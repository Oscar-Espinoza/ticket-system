<!--
  The issue list's
  side pane (desktop) / right sheet (below lg). `useIsDesktop` is re-exported
  from the module script.
-->
<script module lang="ts">
  export { useIsDesktop } from './use-is-desktop.svelte';
</script>

<script lang="ts">
  import { revealIssue, type issueOrigin } from '@/lib/svelte/workbench-motion';
  import { m } from '@/lib/i18n';
  import type { IssueMutations } from '@/lib/components/issues/use-issue-mutations.svelte';
  import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/lib/components/ui/sheet';
  import { registerHotkeys } from '@/lib/svelte/hotkeys.svelte';
  import type { IssueRow } from '@/lib/issue-model';
  import IssueDetail from './issue-detail.svelte';
  import { useIsDesktop } from './use-is-desktop.svelte';

  let {
    issue, expanded = false, origin,
    mutations,
    onClose,
  }: {
    issue: IssueRow;
    expanded?: boolean;
    origin?: ReturnType<typeof issueOrigin>;
    mutations: IssueMutations;
    onClose: () => void;
  } = $props();

  const desktop = useIsDesktop();

  let panel = $state<HTMLElement | null>(null);
  $effect(() => {
    if (!expanded || !panel) return;
    if (desktop.current) panel.focus({ preventScroll: true });
    return revealIssue(panel, origin);
  });

  // Desktop pane isn't a dialog, so Esc goes through the hotkey registry (which
  // already ignores it inside text fields and while a menu/dialog is open).
  $effect(() => {
    if (!desktop.current) return;
    return registerHotkeys([
      { key: 'Escape', scope: 'Issue', description: m.issues_close(), handler: () => onClose() },
    ]);
  });
</script>

{#snippet detail()}
  {#key issue.id}
    <IssueDetail {issue} {mutations} variant={expanded ? 'page' : 'pane'} {onClose} />
  {/key}
{/snippet}

{#if desktop.current}
  <aside
    bind:this={panel}
    tabindex="-1"
    aria-label={`${issue.key} · ${issue.title}`}
    data-issue-pane={issue.id}
    data-expanded={expanded || undefined}
    class={expanded ? 'fixed inset-x-0 top-[70px] bottom-0 z-20 overflow-y-auto bg-background px-[max(4vw,calc((100vw-1180px)/2))] py-7'
      : 'sticky top-0 ml-6 max-h-[calc(100vh-70px)] w-[380px] shrink-0 self-start overflow-y-auto overflow-x-hidden border-l border-border pl-6'}
  >
    {@render detail()}
  </aside>
{:else}
  <Sheet open onOpenChange={(open) => !open && onClose()}>
    <SheetContent
      bind:ref={panel}
      data-expanded={expanded || undefined}
      data-issue-pane={issue.id}
      side="right"
      showCloseButton={false}
      class="data-[side=right]:w-full data-[side=right]:sm:max-w-full overflow-y-auto overflow-x-hidden p-4"
      onCloseAutoFocus={(event) => event.preventDefault()}
    >
      <SheetTitle class="sr-only">{issue.key}</SheetTitle>
      <SheetDescription class="sr-only">{issue.title}</SheetDescription>
      {@render detail()}
    </SheetContent>
  </Sheet>
{/if}
