<!--
  Issue timeline (Gantt): one row per issue, grouped by the current grouping,
  a bar from startDate (else the creation day) to dueDate. Drag the bar to
  move both dates, its edges to change one; snapping is per day. Issues
  without a due date get a dashed stub whose right edge sets one.

  A press without movement opens the issue; Esc cancels a drag. Keyboard on a
  focused bar: ←/→ move a day, Shift+←/→ change the due date, Enter opens.

  Client only: "today", the zoom (localStorage) and the scroll position — the
  registry renders it only in the browser.
-->
<script lang="ts">
  import { m, dateFormat } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import CalendarRangeIcon from '@lucide/svelte/icons/calendar-range';

  import ChoiceToggle from '@/lib/components/choice-toggle.svelte';
  import { BarDrag, type DragMode } from '@/lib/components/timeline/bar-drag.svelte';
  import { TimelineScale, shiftDate, type Dates } from '@/lib/components/timeline/scale';
  import { useDisplayOptions } from '@/lib/components/issues/display-options.svelte';
  import { isPendingIssue } from '@/lib/components/issues/use-issue-mutations.svelte';
  import { useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { EmptyState, StateIcon } from '@/lib/components/ui-icons';
  import { addDays, formatDueDate, toDateString } from '@/lib/dates';
  import type { IssueGroup } from '@/lib/issue-grouping';
  import type { IssuePatch, IssueRow } from '@/lib/issue-model';
  import { NAME_COLUMN } from './timeline-layout';
  import { cn } from '@/lib/utils';
  import type { IssueViewProps } from '@/lib/components/issues/views';
  import { readStorage, writeStorage } from '@/lib/svelte/storage';
  import TimelineRow, { type TimelineBar } from './timeline-row.svelte';

  let { groups, mutations, selectedId, onSelect }: IssueViewProps = $props();

  type Zoom = 'week' | 'month';
  const ZOOMS = [
    { value: 'week', label: m.issues_tl_week() },
    { value: 'month', label: m.issues_tl_month() },
  ] as const;
  const PX_PER_DAY: Record<Zoom, number> = { week: 36, month: 12 };
  const ZOOM_KEY = 'issues-timeline-zoom';

  const STUB_DAYS = 2; // no due date: a 3-day dashed stub

  const weekdayLabel = dateFormat({ weekday: 'narrow' });

  function readZoom(): Zoom {
    return readStorage(ZOOM_KEY) === 'month' ? 'month' : 'week';
  }

  /** From the start date (or the day it was created) to the due date, or to a stub without one. */
  function spanOf(issue: IssueRow): Dates {
    const start = issue.startDate ?? toDateString(new Date(issue.createdAt));
    if (!issue.dueDate) return { start, end: shiftDate(start, STUB_DAYS) };
    // Due before the (derived) start: draw a one-day bar on the due date.
    return { start: issue.dueDate < start ? issue.dueDate : start, end: issue.dueDate };
  }

  const displayOptions = useDisplayOptions();
  const display = $derived(displayOptions.current);
  const canWrite = useProjectPermission('write');
  let scrollEl = $state<HTMLDivElement | null>(null);
  let zoom = $state<Zoom>(readZoom());
  const today = toDateString(new Date());
  const px = $derived(PX_PER_DAY[zoom]);

  function setZoom(next: Zoom) {
    zoom = next;
    // Blocked storage: the zoom still applies for this visit.
    writeStorage(ZOOM_KEY, next);
  }

  const visible: IssueGroup[] = $derived(display.showEmptyGroups ? groups : groups.filter((g) => g.issues.length > 0));
  const issues = $derived(visible.flatMap((g) => g.issues));

  // Every bar, and today −2 weeks / +2 months.
  const scale = $derived(
    new TimelineScale(px, issues.map(spanOf), { start: shiftDate(today, -14), end: shiftDate(today, 60) }),
  );
  const todayX = $derived(scale.middle(today));

  // Week zoom: every day (+ weekend shading); month zoom: Mondays.
  const ticks = $derived.by(() => {
    const list: { key: string; left: number; label: string; weekend: boolean }[] = [];
    for (let i = 0; i < scale.totalDays; i++) {
      const d = addDays(scale.origin, i);
      const weekend = d.getDay() === 0 || d.getDay() === 6;
      if (zoom === 'week') {
        list.push({ key: toDateString(d), left: i * px, label: `${weekdayLabel.format(d)} ${d.getDate()}`, weekend });
      } else if (d.getDay() === 1) {
        list.push({ key: toDateString(d), left: i * px, label: String(d.getDate()), weekend: false });
      }
    }
    return list;
  });

  function scrollToToday(smooth: boolean) {
    const el = scrollEl;
    if (!el) return;
    el.scrollTo({
      left: scale.scrollTo(today, el, NAME_COLUMN),
      behavior: smooth ? 'smooth' : 'auto',
    });
  }
  // On mount and zoom changes only — not after every reschedule.
  $effect(() => {
    void zoom;
    untrack(() => scrollToToday(false));
  });

  /** Saves only what changed. */
  function save(issue: IssueRow, { start, end }: Dates, mode: DragMode) {
    const span = spanOf(issue);
    const patch: IssuePatch = {};
    if (mode !== 'end' && start !== span.start) patch.startDate = start;
    // Moving a stub keeps "no due date"; an edge drag on it sets one.
    if (mode !== 'start' && end !== span.end && (issue.dueDate || mode === 'end')) patch.dueDate = end;
    if (Object.keys(patch).length) mutations.update(issue, patch);
  }

  function dragDates({ start, end }: Dates, dx: number, mode: DragMode, issue: IssueRow): Dates {
    const days = Math.round(dx / px);
    if (mode === 'move') return { start: shiftDate(start, days), end: shiftDate(end, days) };
    if (mode === 'end') {
      const next = shiftDate(end, days);
      return { start, end: next < start ? start : next };
    }
    const next = shiftDate(start, days);
    // A stub's end just follows; a real due date bounds the start.
    if (!issue.dueDate) return { start: next, end: shiftDate(next, STUB_DAYS) };
    return { start: next > end ? end : next, end };
  }

  const editable = (issue: IssueRow) => canWrite.current && !isPendingIssue(issue);
  const drag = new BarDrag<IssueRow>({
    datesOf: spanOf,
    editable,
    open: (issue) => onSelect?.(issue),
    save,
    drag: dragDates,
    step: 1,
    minDays: 0,
  });

  function barFor(issue: IssueRow): TimelineBar {
    const live = drag.of(issue);
    const { start, end } = live ?? spanOf(issue);
    const stub = !issue.dueDate;
    return {
      ...scale.bar({ start, end }),
      label: stub && !live?.moved
        ? m.issues_tl_no_due({ range: formatDueDate(start) })
        : `${formatDueDate(start)} – ${formatDueDate(end)}`,
      stub: stub && !(live?.moved && live.mode === 'end'),
      editable: editable(issue),
      dragging: live !== null,
    };
  }

  const grouped = $derived(display.groupBy !== 'none');
</script>

{#if issues.length === 0}
  <EmptyState title={m.issues_none_title()} description={m.issues_none_description()}>
    {#snippet icon()}<CalendarRangeIcon />{/snippet}
  </EmptyState>
{:else}
  <div class="flex min-h-0 flex-col gap-2">
    <div class="flex items-center gap-2 text-xs text-muted-foreground">
      <ChoiceToggle label={m.issues_tl_zoom()} options={ZOOMS} value={zoom} onChange={setZoom} />
      <Button variant="ghost" size="xs" onclick={() => scrollToToday(true)}>{m.common_today()}</Button>
      <span class="ml-auto hidden sm:inline">
        {canWrite.current ? m.issues_tl_hint_write() : m.issues_tl_hint_read()}
      </span>
    </div>

    <div
      bind:this={scrollEl}
      class="relative max-h-[calc(100dvh-15rem)] min-h-0 overflow-auto rounded-md border border-border"
    >
      <div class="relative" style:width="{NAME_COLUMN + scale.width}px">
        <!-- Header -->
        <div class="sticky top-0 z-20 flex border-b border-border bg-background">
          <div
            class="sticky left-0 z-30 flex shrink-0 items-end border-r border-border bg-background px-3 pb-1.5 text-xs text-muted-foreground"
            style:width="{NAME_COLUMN}px"
          >
            {m.common_issue_count({ count: issues.length })}
          </div>
          <div class="relative" style:width="{scale.width}px" style:height="44px">
            {#each scale.months as month (month.key)}
              <div
                class="absolute top-0 h-6 truncate border-l border-border px-1.5 text-xs leading-6 text-muted-foreground"
                style:left="{month.left}px"
                style:width="{month.width}px"
              >
                {month.label}
              </div>
            {/each}
            {#each ticks as tick (tick.key)}
              <div
                class={cn(
                  'absolute top-6 h-5 truncate text-[10px] leading-5 text-muted-foreground/80',
                  zoom === 'week' ? 'text-center' : 'border-l border-border/60 pl-1',
                  tick.key === today && 'font-medium text-primary',
                )}
                style:left="{tick.left}px"
                style:width={zoom === 'week' ? `${px}px` : undefined}
              >
                {tick.label}
              </div>
            {/each}
          </div>
        </div>

        <!-- Rows -->
        <div class="relative" role="list" aria-label={m.issues_tl_aria()}>
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-y-0"
            style:left="{NAME_COLUMN}px"
            style:width="{scale.width}px"
          >
            {#if zoom === 'week'}
              {#each ticks.filter((t) => t.weekend) as t (t.key)}
                <div class="absolute inset-y-0 bg-muted/40" style:left="{t.left}px" style:width="{px}px"></div>
              {/each}
            {/if}
            {#each scale.months as month (month.key)}
              <div class="absolute inset-y-0 border-l border-border/60" style:left="{month.left}px"></div>
            {/each}
            {#if todayX !== null}
              <div class="absolute inset-y-0 z-[1] w-px bg-primary" style:left="{todayX}px"></div>
            {/if}
          </div>

          {#each visible as group (group.id)}
            {#if grouped}
              <div
                role="presentation"
                class="sticky left-0 z-10 flex items-center gap-2 border-b border-border bg-muted/50 px-3 text-xs font-medium"
                style:height="28px"
                style:width="{NAME_COLUMN}px"
              >
                {#if group.state}<StateIcon state={group.state} size={14} />{/if}
                {#if !group.state && group.color}
                  <span aria-hidden="true" class="size-2 shrink-0 rounded-full" style:background-color={group.color}></span>
                {/if}
                <span class="truncate">{group.label}</span>
                <span class="text-muted-foreground tabular-nums">{group.issues.length}</span>
              </div>
            {/if}
            {#each group.issues as issue (`${group.id}:${issue.id}`)}
              <TimelineRow
                {issue}
                active={issue.id === selectedId}
                {onSelect}
                bar={barFor(issue)}
                width={scale.width}
                {drag}
              />
            {/each}
          {/each}
        </div>
      </div>
    </div>
  </div>
{/if}
