<!--
  Client-only drag-and-drop wrapper for IssueList, loaded dynamically after
  hydration so @dnd-kit stays out of SSR and the initial JS bundle.
-->
<script lang="ts">
  import { DragDropManager } from '@dnd-kit/dom';
  import { DragDropProvider, DragOverlay, PointerSensor } from '@dnd-kit/svelte';
  import { onDestroy, type Snippet } from 'svelte';
  import type { Attachment } from 'svelte/attachments';

  import { StateIcon } from '@/lib/components/ui-icons';
  import { useSortableGroups, type SortableContainer } from '@/lib/components/views/use-sortable-groups.svelte';
  import { patchForNestedMove, type IssueGroup } from '@/lib/issue-grouping';
  import type { IssuePatch, IssueRow as Issue } from '@/lib/issue-model';
  import { cn } from '@/lib/utils';
  import { useDisplayOptions } from './display-options.svelte';
  import DropList from './drop-list.svelte';
  import IssueRow from './issue-row.svelte';
  import SortableIssueRow from './sortable-issue-row.svelte';
  import { isPendingIssue, type IssueMutations } from './use-issue-mutations.svelte';

  export interface ListSection {
    key: string;
    group: IssueGroup;
    parent?: IssueGroup;
    createPatch: IssuePatch | null;
  }

  let {
    sections,
    leaves,
    collapsed,
    mutations,
    selectedId,
    statusMenuFor,
    canWrite,
    onStatusMenuOpenChange,
    onFocusRow,
    onSelect,
    registerRow,
    header,
  }: {
    sections: ListSection[];
    leaves: ListSection[];
    collapsed: { has: (key: string) => boolean };
    mutations: IssueMutations;
    selectedId?: string | null;
    statusMenuFor: string | null;
    canWrite: boolean;
    onStatusMenuOpenChange: (id: string, open: boolean) => void;
    onFocusRow: (id: string) => void;
    onSelect?: (issue: Issue) => void;
    registerRow: (id: string) => Attachment<HTMLElement>;
    header: Snippet<[ListSection]>;
  } = $props();

  const sensors = [PointerSensor];
  const manager = new DragDropManager({ sensors });
  onDestroy(() => manager.destroy());

  const display = useDisplayOptions();
  const path = (s: ListSection) => (s.parent ? [s.parent, s.group] : [s.group]);
  const containers: SortableContainer[] = $derived(
    leaves.map((section) => ({
      id: section.key,
      issues: section.group.issues,
      patchFrom: (issue: Issue, fromId: string) => {
        const from = leaves.find((l) => l.key === fromId);
        return patchForNestedMove(issue, path(section), from ? path(from) : []);
      },
    })),
  );
  const sortable = useSortableGroups(() => ({
    containers,
    mutations,
    manual: display.current.orderBy === 'manual',
  }));
</script>

<DragDropProvider {manager} {sensors} {...sortable.handlers}>
  <div data-issue-list data-dragging={sortable.dragging || undefined} class="flex flex-col">
    {#each sections as section (section.key)}
      {#if !(section.parent && collapsed.has(section.parent.id))}
        {@const showHeader = section.group.kind !== 'none'}
        {@const leaf = !section.group.subgroups}
        {@const items = leaf ? sortable.itemsOf(section.key) : []}
        <section aria-labelledby={showHeader ? `group-${section.key}` : undefined}>
          {#if showHeader}{@render header(section)}{/if}
          {#if leaf && !collapsed.has(section.key)}
            <DropList
              id={section.key}
              class={cn('flex flex-col py-1', items.length === 0 && sortable.dragging && 'min-h-9')}
            >
              {#each items as { id, issue }, index (id)}
                <SortableIssueRow {id} {index} group={section.key} disabled={!canWrite || isPendingIssue(issue)}>
                  {#snippet children(sortableAttach)}
                    <IssueRow
                      {@attach sortableAttach}
                      {@attach registerRow(issue.id)}
                      {issue}
                      active={issue.id === selectedId}
                      statusMenuOpen={statusMenuFor === issue.id}
                      onStatusMenuOpenChange={(open) => onStatusMenuOpenChange(issue.id, open)}
                      onUpdate={(patch) => mutations.update(issue, patch)}
                      onFocus={() => onFocusRow(issue.id)}
                      onSelect={onSelect ? () => onSelect(issue) : undefined}
                    />
                  {/snippet}
                </SortableIssueRow>
              {/each}
            </DropList>
          {/if}
        </section>
      {/if}
    {/each}
  </div>
  <DragOverlay dropAnimation={null}>
    {#snippet children(source)}
      {@const issue = sortable.issueOf(String(source.id))}
      {#if issue}
        <div
          class="flex h-9 items-center gap-3 rounded-md border border-border bg-background px-2 text-sm shadow-popover"
        >
          <StateIcon state={issue.state} size={14} />
          <span class="shrink-0 font-mono text-xs text-muted-foreground">{issue.key}</span>
          <span class="truncate">{issue.title}</span>
        </div>
      {/if}
    {/snippet}
  </DragOverlay>
</DragDropProvider>
