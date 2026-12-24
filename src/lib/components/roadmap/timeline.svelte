<!--
  Gantt timeline of dated items (epics). Data-agnostic: the project roadmap
  passes editable items + onChangeDates; the initiative page renders it
  read-only across projects. Dates are YYYY-MM-DD in the viewer's calendar.

  Dragging: the bar moves in whole weeks; the edges snap the start to a
  Monday and the target to a Sunday, and never cross (min one week). A press
  without movement is a click (opens the item). Esc cancels a drag.

  Dependencies (optional): SVG connectors from each blocker bar's end to the
  blocked bar's start, following bars live while dragging. A connector turns
  red when the blocked item starts on or before its blocker's target date.
-->
<script module lang="ts">
  import { m } from '@/lib/i18n';
  import type { EpicStatus, Progress } from '@/lib/epic-model';

  // Labels are read when shown, in the reader's language.
  export const ZOOMS = [
    { value: 'weeks', get label() { return m.projects_zoom_weeks(); } },
    { value: 'months', get label() { return m.projects_zoom_months(); } },
    { value: 'quarters', get label() { return m.projects_zoom_quarters(); } },
  ] as const;
  export type Zoom = (typeof ZOOMS)[number]['value'];

  export interface TimelineItem {
    id: string;
    name: string;
    color: string | null;
    status: EpicStatus;
    startDate: string | null;
    targetDate: string | null;
    progress: Progress;
    href: string;
    /** Shown after the name (e.g. the project key on initiatives). */
    meta?: string;
    milestones: { id: string; name: string; targetDate: string | null }[];
    editable: boolean;
  }

  /** `from` blocks `to` (item ids). */
  export interface TimelineDependency {
    id: string;
    from: string;
    to: string;
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { goto } from '$app/navigation';

  import EpicIcon from '@/lib/components/epics/epic-icon.svelte';
  import EpicStatusIcon from '@/lib/components/epics/epic-status-icon.svelte';
  import MilestoneGlyph from '@/lib/components/epics/milestone-glyph.svelte';
  import { BarDrag, type DragMode } from '@/lib/components/timeline/bar-drag.svelte';
  import { TimelineScale, shiftDate, type Dates } from '@/lib/components/timeline/scale';
  import { isClosedEpic, progressPercent } from '@/lib/epic-model';
  import { addDays, formatDueDate, fromDateString, toDateString } from '@/lib/dates';
  import { cn } from '@/lib/utils';

  const PX_PER_DAY: Record<Zoom, number> = { weeks: 28, months: 8, quarters: 3 };

  const ROADMAP_NAME_COLUMN = 240;
  const ROW_HEIGHT = 36;
  const STUB_DAYS = 13; // one-sided dates render as a two-week stub
  const MARKER_KINDS = ['ok', 'conflict'] as const;

  /** Nearest Monday (start) or Sunday (end) to `date`. */
  function snapToWeek(date: Date, edge: 'start' | 'end'): Date {
    const target = edge === 'start' ? 1 : 0;
    const diff = (target - date.getDay() + 7) % 7; // days forward to the edge weekday
    return addDays(date, diff > 3 ? diff - 7 : diff);
  }

  /** Effective span; one-sided items get a stub. */
  function spanOf({ startDate, targetDate }: Pick<TimelineItem, 'startDate' | 'targetDate'>): Dates {
    return {
      start: startDate ?? shiftDate(targetDate!, -STUB_DAYS),
      end: targetDate ?? shiftDate(startDate!, STUB_DAYS),
    };
  }

  /** Curved when the target is comfortably to the right, else an elbow through the row gap. */
  function connectorPath(x1: number, y1: number, x2: number, y2: number) {
    if (x2 - x1 >= 16) {
      const c = Math.min(40, (x2 - x1) / 2);
      return `M ${x1} ${y1} C ${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}`;
    }
    const gap = y2 > y1 ? y2 - ROW_HEIGHT / 2 : y2 + ROW_HEIGHT / 2;
    return `M ${x1} ${y1} H ${x1 + 8} V ${gap} H ${x2 - 8} V ${y2} H ${x2}`;
  }

  let {
    items,
    zoom,
    onChangeDates,
    dependencies = [],
    class: className,
  }: {
    /** Items with at least one date (others are ignored). */
    items: TimelineItem[];
    zoom: Zoom;
    /** Connectors between items; ones touching undated/missing items are skipped. */
    dependencies?: TimelineDependency[];
    /** Omit for a read-only timeline. */
    onChangeDates?: (id: string, dates: { startDate?: string; targetDate?: string }) => void;
    class?: string;
  } = $props();

  let scrollEl = $state<HTMLDivElement | null>(null);
  const today = toDateString(new Date());
  const uid = $props.id();
  const markerId = `dep-${uid.replace(/[^a-zA-Z0-9]/g, '')}`;
  const px = $derived(PX_PER_DAY[zoom]);

  const dated = $derived(items.filter((item) => item.startDate || item.targetDate));

  // Every item and today −1 / +3 months (+6 zoomed out), with a month to spare.
  const scale = $derived(new TimelineScale(
    px,
    dated.map(spanOf),
    { start: shiftDate(today, -31), end: shiftDate(today, zoom === 'quarters' ? 183 : 92) },
    1,
  ));
  const todayX = $derived(scale.middle(today));

  const canEdit = (item: TimelineItem) => item.editable && Boolean(onChangeDates);
  const drag = new BarDrag<TimelineItem>({
    datesOf: spanOf,
    editable: canEdit,
    open: (item) => void goto(item.href),
    save,
    drag: dragDates,
    step: 7,
    minDays: 6,
  });

  const connectors = $derived.by(() => {
    const rowOf = new Map(dated.map((item, index) => [item.id, index]));
    return dependencies.flatMap((dep) => {
      const fromRow = rowOf.get(dep.from);
      const toRow = rowOf.get(dep.to);
      if (fromRow === undefined || toRow === undefined) return [];
      const blocker = dated[fromRow];
      const blocked = dated[toRow];
      const from = drag.of(blocker) ?? spanOf(blocker);
      const to = drag.of(blocked) ?? spanOf(blocked);
      // Only real dates can conflict (stubs are placeholders); live while dragging.
      const conflict = Boolean(blocker.targetDate && blocked.startDate) && to.start <= from.end;
      return [
        {
          ...dep,
          conflict,
          blockerName: blocker.name,
          path: connectorPath(
            scale.x(from.end) + px,
            fromRow * ROW_HEIGHT + ROW_HEIGHT / 2,
            scale.x(to.start),
            toRow * ROW_HEIGHT + ROW_HEIGHT / 2,
          ),
        },
      ];
    });
  });
  const conflictsOf = $derived.by(() => {
    const map = new Map<string, string[]>();
    for (const c of connectors) {
      if (c.conflict) map.set(c.to, [...(map.get(c.to) ?? []), c.blockerName]);
    }
    return map;
  });

  const weeks = $derived.by(() => {
    const list: { key: string; left: number; label: string }[] = [];
    if (zoom !== 'quarters') {
      for (let d = snapToWeek(scale.origin, 'start'); d <= scale.last; d = addDays(d, 7)) {
        if (d < scale.origin) continue;
        const key = toDateString(d);
        list.push({ key, left: scale.x(key), label: String(d.getDate()) });
      }
    }
    return list;
  });

  // Scroll so today sits a third of the way in — on mount and zoom changes
  // only, not after every reschedule (which may widen the range).
  $effect(() => {
    void zoom;
    const el = scrollEl;
    if (!el) return;
    untrack(() => {
      el.scrollLeft = scale.scrollTo(today, el, ROADMAP_NAME_COLUMN);
    });
  });

  function save(item: TimelineItem, { start, end }: Dates, mode: DragMode) {
    const span = spanOf(item);
    if (start === span.start && end === span.end) return;
    const dates: { startDate?: string; targetDate?: string } = {};
    // A move keeps one-sided items one-sided; an edge drag sets that edge.
    if (mode !== 'end' && (item.startDate || mode === 'start')) dates.startDate = start;
    if (mode !== 'start' && (item.targetDate || mode === 'end')) dates.targetDate = end;
    if (mode === 'start' && !item.targetDate) dates.targetDate = span.end;
    if (mode === 'end' && !item.startDate) dates.startDate = span.start;
    onChangeDates?.(item.id, dates);
  }

  /** Whole weeks: a move by weeks, an edge to the nearest Monday or Sunday, never under a week long. */
  function dragDates({ start, end }: Dates, dx: number, mode: DragMode): Dates {
    if (mode === 'move') {
      const days = Math.round(dx / (px * 7)) * 7;
      return { start: shiftDate(start, days), end: shiftDate(end, days) };
    }
    const days = Math.round(dx / px);
    if (mode === 'start') {
      const next = toDateString(snapToWeek(fromDateString(shiftDate(start, days)), 'start'));
      const latest = shiftDate(end, -6);
      return { start: next > latest ? latest : next, end };
    }
    const next = toDateString(snapToWeek(fromDateString(shiftDate(end, days)), 'end'));
    const earliest = shiftDate(start, 6);
    return { start, end: next < earliest ? earliest : next };
  }
</script>

<div
  bind:this={scrollEl}
  class={cn('relative overflow-x-auto rounded-md border border-border', className)}
>
  <div class="relative" style="width: {ROADMAP_NAME_COLUMN + scale.width}px">
    <!-- Header -->
    <div class="sticky top-0 z-20 flex border-b border-border bg-background">
      <div
        class="sticky left-0 z-30 shrink-0 border-r border-border bg-background px-3 py-1.5 text-xs text-muted-foreground"
        style="width: {ROADMAP_NAME_COLUMN}px"
      >
        {m.projects_timeline_epic()}
      </div>
      <div class="relative" style="width: {scale.width}px; height: {zoom === 'quarters' ? 28 : 44}px">
        {#each scale.months as month (month.key)}
          <div
            class="absolute top-0 h-6 truncate border-l border-border px-1.5 text-xs leading-6 text-muted-foreground"
            style="left: {month.left}px; width: {month.width}px"
          >
            {month.label}
          </div>
        {/each}
        {#each weeks as week (week.key)}
          <div
            class="absolute top-6 h-5 border-l border-border/60 pl-1 text-[10px] leading-5 text-muted-foreground/80"
            style="left: {week.left}px"
          >
            {zoom === 'weeks' || px * 7 >= 40 ? week.label : ''}
          </div>
        {/each}
        {#if todayX !== null}
          <div
            class="absolute bottom-0 z-10 -translate-x-1/2 rounded bg-primary px-1 text-[10px] leading-4 text-primary-foreground"
            style="left: {todayX}px"
          >
            {m.projects_timeline_today()}
          </div>
        {/if}
      </div>
    </div>

    <!-- Rows -->
    <div class="relative" role="list" aria-label={m.projects_timeline()}>
      <!-- Grid: month boundaries + today line. -->
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-y-0"
        style="left: {ROADMAP_NAME_COLUMN}px; width: {scale.width}px"
      >
        {#each scale.months as month (month.key)}
          <div class="absolute inset-y-0 border-l border-border/60" style="left: {month.left}px"></div>
        {/each}
        {#if todayX !== null}
          <div class="absolute inset-y-0 w-px bg-primary" style="left: {todayX}px"></div>
        {/if}
      </div>

      {#if connectors.length > 0}
        <!-- Before the rows in the DOM so the (positioned) bars paint over it. -->
        <svg
          aria-hidden="true"
          class="pointer-events-none absolute top-0 overflow-visible"
          style="left: {ROADMAP_NAME_COLUMN}px; width: {scale.width}px; height: {dated.length * ROW_HEIGHT}px"
        >
          <defs>
            {#each MARKER_KINDS as kind (kind)}
              <marker
                id={`${markerId}-${kind}`}
                viewBox="0 0 6 6"
                refX="5"
                refY="3"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path
                  d="M0,0 L6,3 L0,6 z"
                  class={kind === 'conflict' ? 'fill-destructive' : 'fill-muted-foreground'}
                />
              </marker>
            {/each}
          </defs>
          {#each connectors as c (c.id)}
            <path
              d={c.path}
              fill="none"
              stroke-width={1.25}
              stroke-dasharray={c.conflict ? '4 3' : undefined}
              marker-end={`url(#${markerId}-${c.conflict ? 'conflict' : 'ok'})`}
              class={c.conflict ? 'stroke-destructive' : 'stroke-muted-foreground/70'}
            />
          {/each}
        </svg>
      {/if}

      {#each dated as item (item.id)}
        {@const live = drag.of(item)}
        {@const span = live ?? spanOf(item)}
        {@const blockers = conflictsOf.get(item.id)}
        {@const bar = scale.bar(span)}
        {@const percent = progressPercent(item.progress)}
        {@const editable = canEdit(item)}
        {@const color = item.color ?? 'var(--color-primary)'}
        {@const muted = isClosedEpic(item.status)}
        {@const baseLabel = m.projects_timeline_item_label({
          name: item.name,
          start: formatDueDate(span.start),
          end: formatDueDate(span.end),
          percent,
        })}
        {@const label = blockers
          ? m.projects_timeline_starts_before({
              label: baseLabel,
              blockers: blockers.join(', '),
              count: blockers.length,
            })
          : baseLabel}
        <div
          role="listitem"
          class="flex border-b border-border last:border-b-0"
          style="height: {ROW_HEIGHT}px"
        >
          <a
            href={item.href}
            class="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-border bg-background px-3 text-sm outline-none hover:bg-accent focus-visible:bg-accent"
            style="width: {ROADMAP_NAME_COLUMN}px"
          >
            <EpicIcon color={item.color} />
            <span class="min-w-0 flex-1 truncate">{item.name}</span>
            {#if item.meta}
              <span class="shrink-0 font-mono text-[10px] text-muted-foreground">{item.meta}</span>
            {/if}
            <EpicStatusIcon status={item.status} />
          </a>
          <div class="relative" style="width: {scale.width}px">
            <div
              role="button"
              tabindex="0"
              aria-label={label}
              aria-keyshortcuts={editable
                ? 'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight Enter'
                : 'Enter'}
              title={editable
                ? m.projects_timeline_hint({ label })
                : label}
              class={cn(
                'group absolute top-1.5 flex h-6 items-center overflow-hidden rounded-md text-xs outline-none select-none',
                'focus-visible:ring-2 focus-visible:ring-ring',
                editable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                muted && 'opacity-60',
                (!item.startDate || !item.targetDate) && 'border border-dashed',
                blockers && 'ring-2 ring-destructive/70',
              )}
              style="left: {bar.left}px; width: {bar.width}px; border-color: {color}; background-color: color-mix(in oklab, {color} 22%, transparent); touch-action: none"
              {...drag.bar(item)}
            >
              <div
                aria-hidden="true"
                class="absolute inset-y-0 left-0"
                style="width: {percent}%; background-color: color-mix(in oklab, {color} 45%, transparent)"
              ></div>
              <span class="relative truncate px-2 font-medium">
                {live?.moved
                  ? `${formatDueDate(live.start)} – ${formatDueDate(live.end)}`
                  : bar.width > 60
                    ? item.name
                    : ''}
              </span>
              {#if editable}
                <span
                  aria-hidden="true"
                  class="absolute inset-y-0 left-0 w-2 cursor-ew-resize opacity-0 group-hover:opacity-100"
                  style="background-color: {color}"
                  {...drag.edge(item, 'start')}
                ></span>
                <span
                  aria-hidden="true"
                  class="absolute inset-y-0 right-0 w-2 cursor-ew-resize opacity-0 group-hover:opacity-100"
                  style="background-color: {color}"
                  {...drag.edge(item, 'end')}
                ></span>
              {/if}
            </div>

            {#each item.milestones as milestone (milestone.id)}
              {#if milestone.targetDate}
                <span
                  title={`${milestone.name} · ${formatDueDate(milestone.targetDate)}`}
                  class="absolute top-1/2 z-[1] -translate-x-1/2 -translate-y-1/2 rounded-sm bg-background"
                  style="left: {scale.x(milestone.targetDate) + px / 2}px"
                >
                  <MilestoneGlyph color={item.color} class="size-3.5" />
                </span>
              {/if}
            {/each}
          </div>
        </div>
      {/each}
    </div>
  </div>
</div>
