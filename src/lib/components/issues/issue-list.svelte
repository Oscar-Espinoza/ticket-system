<!--
  Grouped issue list with drag-to-reorder / move between groups, collapsible
  (sub)group headers, j/k cursor, `s` status menu and Enter to open.
  GroupIcon is group-icon.svelte next to this file.
-->
<script lang="ts">
  import { currentLocale, m } from '@/lib/i18n';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import type { Component } from 'svelte';
  import type { Attachment } from 'svelte/attachments';
  import { SvelteSet } from 'svelte/reactivity';

  import { useProjectData, useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import { useSubIssueCounts } from '@/lib/components/views/view-context.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { registerHotkeys } from '@/lib/svelte/hotkeys.svelte';
  import { mergePatches, type IssueGroup } from '@/lib/issue-grouping';
  import type { IssuePatch, IssueRow as Issue } from '@/lib/issue-model';
  import { cn } from '@/lib/utils';
  import { useDisplayOptions } from './display-options.svelte';
  import { ISSUE_ROW_ATTR, focusedIssueRowId } from './issue-dom';
  import GroupIcon from './group-icon.svelte';
  import type { ListSection } from './issue-list-dnd.svelte';
  import IssueRow from './issue-row.svelte';
  import { useHasSelection, useIssueSelection } from './selection.svelte';
  import type { IssueMutations } from './use-issue-mutations.svelte';

  type Section = ListSection;

  let {
    groups,
    mutations,
    selectedId,
    onSelect,
    onCreate,
  }: {
    /** With `subgroups` filled when sub-grouping is on. */
    groups: IssueGroup[];
    mutations: IssueMutations;
    selectedId?: string | null;
    onSelect?: (issue: Issue) => void;
    /** Group header "+" — receives the group's patch. */
    onCreate?: (patch: IssuePatch | null) => void;
  } = $props();

  const projectData = useProjectData();
  const display = useDisplayOptions();
  const canWrite = useProjectPermission('write');
  const selection = useIssueSelection();
  const anySelected = useHasSelection();
  const subIssueCounts = useSubIssueCounts();
  const renderNow = Date.now();
  const locale = $derived(currentLocale());
  let cursorId = $state<string | null>(null);
  let statusMenuFor = $state<string | null>(null);
  const collapsed = new SvelteSet<string>();
  // Last mounted row element per issue (focus target for j/k).
  const rowRefs = new Map<string, HTMLElement>();

  // Load @dnd-kit on the client only when the user can reorder issues.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let DndList = $state.raw<Component<any> | null>(null);
  $effect(() => {
    if (!canWrite.current || DndList) return;
    let cancelled = false;
    void import('./issue-list-dnd.svelte').then((mod) => {
      if (!cancelled) DndList = mod.default;
    });
    return () => {
      cancelled = true;
    };
  });

  const sections: Section[] = $derived(
    groups.flatMap((group): Section[] => {
      if (!group.subgroups) return [{ key: group.id, group, createPatch: group.patch }];
      const subs = group.subgroups.filter((s) => display.current.showEmptyGroups || s.issues.length > 0);
      return [
        { key: group.id, group, createPatch: group.patch },
        ...subs.map((sub) => ({
          key: `${group.id}::${sub.id}`,
          group: sub,
          parent: group,
          createPatch: mergePatches(group.patch, sub.patch),
        })),
      ];
    }),
  );
  // Leaf sections hold the rows; a parent with subgroups only has a header.
  const leaves = $derived(sections.filter((s) => s.parent || !s.group.subgroups));
  const isHidden = (s: Section) => collapsed.has(s.parent?.id ?? '') || collapsed.has(s.key);

  const flat = $derived(leaves.filter((s) => !isHidden(s)).flatMap((s) => s.group.issues));

  /** Remember the row element (the last mounted one wins). */
  const registerRow =
    (id: string): Attachment<HTMLElement> =>
    (el) => {
      rowRefs.set(id, el);
      return () => {
        rowRefs.delete(id);
      };
    };

  const focusRow = (id: string) => {
    cursorId = id;
    rowRefs.get(id)?.focus();
  };

  const move = (delta: 1 | -1) => {
    if (flat.length === 0) return;
    const index = flat.findIndex((issue) => issue.id === cursorId);
    const next =
      index === -1 ? (delta === 1 ? 0 : flat.length - 1) : Math.min(flat.length - 1, Math.max(0, index + delta));
    focusRow(flat[next].id);
  };

  const openStatusMenu = () => {
    const id = focusedIssueRowId() ?? cursorId;
    if (id && flat.some((issue) => issue.id === id)) statusMenuFor = id;
  };

  const openFocused = () => {
    const focusedId = focusedIssueRowId();
    const issue = flat.find((i) => i.id === focusedId);
    if (issue && onSelect) onSelect(issue);
  };

  $effect(() =>
    registerHotkeys([
      { key: 'j', scope: 'Issues', description: m.editor_hotkey_next_issue(), handler: () => move(1) },
      { key: 'k', scope: 'Issues', description: m.editor_hotkey_prev_issue(), handler: () => move(-1) },
      {
        key: 's',
        scope: 'Issues',
        description: m.common_hotkey_change_status(),
        handler: () => openStatusMenu(),
      },
    ]),
  );

  // Enter only means something once a detail view exists to open.
  const selectable = $derived(Boolean(onSelect));
  $effect(() => {
    if (!selectable) return;
    return registerHotkeys([
      {
        key: 'Enter',
        scope: 'Issues',
        description: m.common_hotkey_open_focused(),
        when: (event) => event.target instanceof HTMLElement && event.target.hasAttribute(ISSUE_ROW_ATTR),
        handler: () => openFocused(),
      },
    ]);
  });

  const toggleCollapsed = (key: string) => {
    if (collapsed.has(key)) collapsed.delete(key);
    else collapsed.add(key);
  };

  const countOf = (group: IssueGroup) =>
    group.subgroups ? new Set(group.subgroups.flatMap((s) => s.issues.map((i) => i.id))).size : group.issues.length;
</script>

{#snippet header(section: Section)}
  {@const isCollapsed = collapsed.has(section.key)}
  <h2
    id={`group-${section.key}`}
    class={cn(
      'group/header sticky z-10 -mx-2 flex h-11 items-center gap-2 border-b border-border bg-background pr-4 text-base font-semibold text-muted-foreground',
      section.parent ? 'top-11 pl-9' : 'top-0 pl-2',
    )}
  >
    <button
      type="button"
      onclick={() => toggleCollapsed(section.key)}
      aria-expanded={!isCollapsed}
      aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${section.group.label}`}
      class="flex size-5 items-center justify-center rounded outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ChevronRightIcon class={cn('size-3 transition-transform', !isCollapsed && 'rotate-90')} />
    </button>
    <GroupIcon group={section.group} />
    <span class="truncate text-foreground">{section.group.label}</span>
    <span class="tabular-nums">{countOf(section.group)}</span>
    {#if onCreate && section.createPatch && canWrite.current}
      <Button
        variant="ghost"
        size="icon-xs"
        class="ml-auto opacity-0 group-hover/header:opacity-100 focus-visible:opacity-100"
        aria-label={`New ${section.group.label} issue`}
        onclick={() => onCreate(section.createPatch)}
      >
        <PlusIcon />
      </Button>
    {/if}
  </h2>
{/snippet}

{#if DndList}
  <DndList
    {sections}
    {leaves}
    {collapsed}
    {mutations}
    {selectedId}
    {statusMenuFor}
    canWrite={canWrite.current}
    onStatusMenuOpenChange={(id: string, open: boolean) => (statusMenuFor = open ? id : null)}
    onFocusRow={(id: string) => (cursorId = id)}
    {onSelect}
    {registerRow}
    {header}
  />
{:else}
  <div data-issue-list class="flex flex-col">
    {#each sections as section (section.key)}
      {#if !(section.parent && collapsed.has(section.parent.id))}
        {@const showHeader = section.group.kind !== 'none'}
        {@const leaf = !section.group.subgroups}
        <section aria-labelledby={showHeader ? `group-${section.key}` : undefined}>
          {#if showHeader}{@render header(section)}{/if}
          {#if leaf && !collapsed.has(section.key)}
            <ul class="flex flex-col py-1">
              {#each section.group.issues as issue (issue.id)}
                <li>
                  <IssueRow
                    {@attach registerRow(issue.id)}
                    {issue}
                    active={issue.id === selectedId}
                    statusMenuOpen={statusMenuFor === issue.id}
                    onStatusMenuOpenChange={(open) => (statusMenuFor = open ? issue.id : null)}
                    onUpdate={(patch) => mutations.update(issue, patch)}
                    onFocus={() => (cursorId = issue.id)}
                    onSelect={onSelect ? () => onSelect(issue) : undefined}
                    canWrite={canWrite.current}
                    displayOptions={display.current}
                    estimateScale={projectData.project.estimateScale}
                    selectionCtx={selection}
                    anySelected={anySelected.current}
                    subIssueCount={subIssueCounts.current.get(issue.id) ?? null}
                    {renderNow}
                    {locale}
                  />
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      {/if}
    {/each}
  </div>
{/if}
