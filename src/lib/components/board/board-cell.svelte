<!-- One column (or column × swimlane) drop area. -->
<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import { m } from '@/lib/i18n';
  import { useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import { createDroppable } from '@dnd-kit/svelte';

  import type { IssueViewProps } from '@/lib/components/issues/views';
  import type { IssueGroup } from '@/lib/issue-grouping';
  import type { IssueRow } from '@/lib/issue-model';
  import { cn } from '@/lib/utils';
  import BoardCard from './board-card.svelte';


  interface Cell {
    id: string;
    column: IssueGroup;
    lane: IssueGroup | null;
  }

  let {
    cell, mutations, onCreate, visibleOnPhone,
    items,
    selectedId,
    onSelect,
  }: {
    cell: Cell;
    visibleOnPhone: boolean;
    mutations: IssueViewProps['mutations'];
    onCreate: IssueViewProps['onCreate'];
    items: (containerId: string) => { id: string; issue: IssueRow }[];
    selectedId: string | null;
    onSelect: IssueViewProps['onSelect'];
  } = $props();

  const canWrite = useProjectPermission('write');
  const droppable = createDroppable({
    get id() {
      return cell.id;
    },
    type: 'column',
    accept: 'issue',
    // CollisionPriority.Low: the cards inside win, the cell catches the rest.
    collisionPriority: 1,
  });
</script>

<div
  {@attach droppable.attach}
  data-board-column={cell.id}
  data-phone-hidden={!visibleOnPhone || undefined}
  class={cn(
    'flex min-h-24 shrink-0 flex-col gap-3 rounded-lg transition-colors',
    droppable.isDropTarget && 'bg-accent ring-1 ring-ring/40',
  )}
  style="width:var(--column-width, 272px)"
>
  {#each items(cell.id) as { id, issue }, index (id)}
    <BoardCard
      {id}
      {index}
      container={cell.id}
      {issue} {mutations}
      active={issue.id === selectedId}
      onSelect={onSelect ? () => onSelect(issue) : undefined}
    />
  {/each}
  {#if canWrite.current && !cell.lane}
    <button class="flex items-center gap-2 rounded-md px-1 py-2 text-sub hover:bg-muted" onclick={() => onCreate(cell.column.patch)}>
      <Plus size={16} />{m.issues_new_issue()}
    </button>
  {/if}
</div>
