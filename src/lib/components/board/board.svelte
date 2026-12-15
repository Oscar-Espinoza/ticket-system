<!--
  Kanban board: columns per group, optional swimlanes (sub-grouping), drag to
  move / reorder (pointer + keyboard: Space picks up, arrows move one column,
  Space/Enter drops, Esc cancels). —
  the default export, loaded lazily by the issues view registry (IssueViewProps).
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { DragDropManager } from '@dnd-kit/dom';
  import { DragDropProvider, DragOverlay, KeyboardSensor, PointerSensor } from '@dnd-kit/svelte';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import { onDestroy, onMount } from 'svelte';
  import { SvelteSet, MediaQuery } from 'svelte/reactivity';

  import { useDisplayOptions } from '@/lib/components/issues/display-options.svelte';
  import GroupIcon from '@/lib/components/issues/group-icon.svelte';
  import type { IssueViewProps } from '@/lib/components/issues/views';
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import { useSortableGroups, type SortableContainer } from '@/lib/components/views/use-sortable-groups.svelte';
  import { registerHotkeys } from '@/lib/svelte/hotkeys.svelte';
  import { groupIssues, patchForNestedMove, type IssueGroup } from '@/lib/issue-grouping';
  import type { IssueRow } from '@/lib/issue-model';
  import { cn } from '@/lib/utils';
  import BoardCardContent from './board-card-content.svelte';
  import BoardCell from './board-cell.svelte';
  import { COLUMN_GAP, COLUMN_WIDTH } from './board-layout';
  import ColumnHeader from './column-header.svelte';

  interface Cell {
    /** Container id: the column id, or `lane::column` with swimlanes. */
    id: string;
    column: IssueGroup;
    lane: IssueGroup | null;
  }

  let { groups, issues, mutations, selectedId, onSelect, onCreate }: IssueViewProps = $props();

  const narrow = new MediaQuery('(max-width: 639px)', false);
  // Lazy SSR boundaries can hydrate after matchMedia already has a value.
  // Match server markup for that first render, then select a phone lane.
  let mounted = $state(false);
  onMount(() => { mounted = true; });
  const mobile = $derived(mounted && narrow.current);
  let chosen = $state('');
  const active = $derived(groups.find(g => g.id === chosen) ?? groups.find(g => g.state?.type === 'started') ?? groups[0]);
  let width = $state(0);
  const columnWidth = $derived(mobile ? width : Math.max(COLUMN_WIDTH,
    (width + COLUMN_GAP) / Math.max(groups.length, 1) - COLUMN_GAP));

  // One arrow press moves a picked-up card exactly one column. Enter is left to
  // the card (open detail), so only Space picks up.
  const sensors = [
    PointerSensor,
    KeyboardSensor.configure({
      offset: { get x() { return columnWidth + COLUMN_GAP; }, y: 48 },
      keyboardCodes: {
        start: ['Space'],
        cancel: ['Escape'],
        end: ['Space', 'Enter'],
        up: ['ArrowUp'],
        down: ['ArrowDown'],
        left: ['ArrowLeft'],
        right: ['ArrowRight'],
      },
    }),
  ];
  // dnd-kit#2112: the provider would create its manager with the default
  // sensors and apply ours only later in an effect, so cards registering first
  // would keep the default KeyboardSensor. Build it here and still pass `sensors`.
  const manager = new DragDropManager({ sensors });
  onDestroy(() => manager.destroy());

  const data = useProjectData();
  const display = useDisplayOptions();
  const collapsed = new SvelteSet<string>();

  $effect(() =>
    registerHotkeys([
      { key: 'Space', scope: 'Board', description: m.common_hotkey_pick_up_drop(), passive: true },
      { key: '← → ↑ ↓', scope: 'Board', description: m.common_hotkey_move_picked_up(), passive: true },
      { key: 'Esc', scope: 'Board', description: m.common_hotkey_cancel_move(), passive: true },
    ]),
  );

  const subGroupBy = $derived(display.current.subGroupBy);
  const swimlanes = $derived(subGroupBy !== null && groups[0]?.kind !== subGroupBy);
  const lanes: (IssueGroup | null)[] = $derived(
    swimlanes && subGroupBy !== null
      ? groupIssues(issues, subGroupBy, data).filter(
          (lane) => display.current.showEmptyGroups || lane.issues.length > 0,
        )
      : [null],
  );

  const cells: Cell[] = $derived(
    lanes.flatMap((lane) =>
      groups.map((column) => ({
        id: lane ? `${lane.id}::${column.id}` : column.id,
        column,
        lane,
      })),
    ),
  );
  const cellIssues = (cell: Cell): IssueRow[] => {
    if (!cell.lane) return cell.column.issues;
    const inLane = new Set(cell.lane.issues.map((i) => i.id));
    return cell.column.issues.filter((i) => inLane.has(i.id));
  };
  const path = (cell: Cell) => (cell.lane ? [cell.column, cell.lane] : [cell.column]);
  const containers: SortableContainer[] = $derived(
    cells.map((cell) => ({
      id: cell.id,
      issues: cellIssues(cell),
      patchFrom: (issue: IssueRow, fromId: string) => {
        const from = cells.find((c) => c.id === fromId);
        return patchForNestedMove(issue, path(cell), from ? path(from) : []);
      },
    })),
  );
  const sortable = useSortableGroups(() => ({
    containers,
    mutations,
    manual: display.current.orderBy === 'manual',
  }));

  const toggleLane = (id: string) => {
    if (collapsed.has(id)) collapsed.delete(id);
    else collapsed.add(id);
  };
</script>

<DragDropProvider {manager} {sensors} {...sortable.handlers}>
  <div
    data-board
    data-dragging={sortable.dragging || undefined}
    bind:clientWidth={width}
    style:--column-width={mobile ? '100cqw' : `max(${COLUMN_WIDTH}px, calc((100cqw + ${COLUMN_GAP}px) / ${Math.max(groups.length, 1)} - ${COLUMN_GAP}px))`}
    class="flex min-w-0 flex-1 flex-col overflow-auto pb-4"

  >
    {#if mobile}
      <div role="group" aria-label={m.settings_brand_lane()} class="mt-3 flex flex-wrap gap-1">
        {#each groups as group (group.id)}
          <button type="button" aria-pressed={active === group} onclick={() => chosen = group.id}
            class="flex min-w-0 flex-auto items-center justify-center gap-1 rounded-md border px-1 py-2 text-xs text-sub aria-pressed:border-input aria-pressed:bg-secondary aria-pressed:text-foreground">
            <GroupIcon {group} /><span class="truncate">{group.label}</span>
          </button>
        {/each}
      </div>
    {/if}
    <div class="sticky top-0 z-10 flex w-max bg-background" style:gap="{COLUMN_GAP}px">
      {#each groups as group (group.id)}
        {#if !mobile || group === active}<ColumnHeader {group} {onCreate} />{/if}
      {/each}
    </div>
    {#each lanes as lane (lane?.id ?? 'all')}
      {@const laneCells = cells.filter((c) => c.lane === lane && (!mobile || c.column === active))}
      {@const isCollapsed = lane !== null && collapsed.has(lane.id)}
      <section aria-label={lane ? lane.label : undefined} class={cn('flex w-max flex-col', lane ? 'pt-2' : 'flex-1')}>
        {#if lane}
          <button
            type="button"
            onclick={() => toggleLane(lane.id)}
            aria-expanded={!isCollapsed}
            class="sticky left-0 mb-1.5 flex h-7 w-fit items-center gap-2 rounded px-1 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRightIcon class={cn('size-3 transition-transform', !isCollapsed && 'rotate-90')} />
            <GroupIcon group={lane} />
            <span class="text-foreground">{lane.label}</span>
            <span class="tabular-nums text-muted-foreground">{lane.issues.length}</span>
          </button>
        {/if}
        {#if !isCollapsed}
          <div class={cn('flex', !lane && 'flex-1 [&>*]:min-h-32')} style:gap="{COLUMN_GAP}px">
            {#each laneCells as cell (cell.id)}
              <BoardCell {cell} {mutations} {onCreate} items={(id) => sortable.itemsOf(id)} {selectedId} {onSelect} />
            {/each}
          </div>
        {/if}
      </section>
    {/each}
  </div>
  <DragOverlay dropAnimation={null}>
    {#snippet children(source)}
      {@const issue = sortable.issueOf(String(source.id))}
      {#if issue}
        <div style:width="{columnWidth}px">
          <BoardCardContent {issue} class="shadow-popover" />
        </div>
      {/if}
    {/snippet}
  </DragOverlay>
</DragDropProvider>
