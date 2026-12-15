<!--
  One list row (`ref` is bindable). Attachments put on <IssueRow> ({@attach …},
  e.g. the list's sortable) land on the row element.
-->
<script module lang="ts">
  import type { EstimateScale } from '@/lib/estimates';
  import type { AppLocale } from '@/lib/i18n';
  import type { DisplayOptions } from './display-options.svelte';
  import type { IssuePatch, IssueRow as Issue } from '@/lib/issue-model';
  import type { SubIssueCount } from '@/lib/components/views/view-context.svelte';
  import type { IssueSelection } from './selection.svelte';

  export interface IssueRowProps {
    issue: Issue;
    active: boolean;
    /** Controlled status picker (the list's `s` hotkey opens it). */
    statusMenuOpen: boolean;
    onStatusMenuOpenChange: (open: boolean) => void;
    onUpdate: (patch: IssuePatch) => void;
    onFocus: () => void;
    onSelect?: () => void;
    /** Optional hoisted list-level values to avoid per-row context lookups on SSR. */
    canWrite?: boolean;
    displayOptions?: DisplayOptions;
    estimateScale?: EstimateScale;
    selectionCtx?: IssueSelection;
    anySelected?: boolean;
    subIssueCount?: SubIssueCount | null;
    renderNow?: number;
    locale?: AppLocale;
    ref?: HTMLDivElement | null;
  }

  const ROW_TIME_TITLE_OPTS: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'medium' };
  const ROW_BASE_CLASS =
    'group flex min-h-12 items-center gap-2 max-sm:flex-wrap max-sm:gap-y-1 max-sm:py-2 border-b px-1 text-sm sm:gap-3 sm:px-3 outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';
  const ROW_BTN_CLASS =
    '-m-1 flex shrink-0 rounded p-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring';
  const CHECKBOX_HIDDEN_CLASS = 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100';
</script>

<script lang="ts">
  import PrBadge from './pr-badge.svelte';
  import { formatDate, m } from '@/lib/i18n';
  import UserRoundIcon from '@lucide/svelte/icons/user-round';

  import { rowAttr } from '@/lib/components/issues/issue-dom';
  import { useProjectData, useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import SlaChip from '@/lib/components/sla/sla-chip.svelte';
  import { Avatar, PriorityIcon, StatusIcon } from '@/lib/components/ui-icons';
  import CycleChip from '@/lib/components/views/cycle-chip.svelte';
  import EpicChip from '@/lib/components/views/epic-chip.svelte';
  import MilestoneChip from '@/lib/components/views/milestone-chip.svelte';
  import StartDateChip from '@/lib/components/views/start-date-chip.svelte';
  import SubIssueChip from '@/lib/components/views/sub-issue-chip.svelte';
  import { useSubIssueCount } from '@/lib/components/views/view-context.svelte';
  import { PRIORITY_LABEL } from '@/lib/issue-model';
  import { useDisplayOptions } from './display-options.svelte';
  import DueDateChip from './due-date-chip.svelte';
  import WaitingOnChip from './waiting-on-chip.svelte';
  import { focusIssueRow } from './issue-dom';
  import EstimateChip from './estimate-chip.svelte';
  import { relativeTime } from '@/lib/relative-time';
  import LabelChips from './label-chips.svelte';
  import RowButton from './row-button.svelte';
  import SelectCheckbox from './select-checkbox.svelte';
  import {
    handleSelectionClick,
    preventShiftSelect,
    useHasSelection,
    useIssueSelection,
  } from './selection.svelte';
  import { isPendingIssue } from './use-issue-mutations.svelte';

  let {
    issue,
    active,
    statusMenuOpen,
    onStatusMenuOpenChange,
    onUpdate,
    onFocus,
    onSelect,
    canWrite: canWriteProp,
    displayOptions: displayProp,
    estimateScale: estimateScaleProp,
    selectionCtx: selectionProp,
    anySelected: anySelectedProp,
    subIssueCount: subIssueCountProp,
    renderNow,
    locale,
    ref = $bindable(null),
    ...rest
  }: IssueRowProps = $props();

  const data = estimateScaleProp === undefined ? useProjectData() : null;
  const canWriteCtx = canWriteProp === undefined ? useProjectPermission('write') : null;
  const displayCtx = displayProp === undefined ? useDisplayOptions() : null;
  const subIssuesCtx = subIssueCountProp === undefined ? useSubIssueCount(() => issue.id) : null;
  const selection = selectionProp ?? useIssueSelection();
  const anySelectedCtx = anySelectedProp === undefined ? useHasSelection() : null;

  const canWriteVal = $derived(canWriteProp !== undefined ? canWriteProp : canWriteCtx!.current);
  const displayVal = $derived(displayProp ?? displayCtx!.current);
  const show = $derived(displayVal.properties);
  const estimateScaleVal = $derived(estimateScaleProp ?? data!.project.estimateScale);
  const subIssueVal = $derived(subIssueCountProp !== undefined ? subIssueCountProp : subIssuesCtx!.current);
  const selectedVal = $derived(selection.enabled && selection.selected.has(issue.id));
  const anySelectedVal = $derived(anySelectedProp !== undefined ? anySelectedProp : anySelectedCtx!.current);
  const selectable = $derived(selection.enabled && !isPendingIssue(issue));

  // Pickers mount on demand (click or `s` hotkey) so 60+ list rows don't
  // instantiate 180+ picker components on SSR or initial hydration.
  let openPicker = $state<'priority' | 'state' | 'assignee' | null>(null);
  const statePickerOpen = $derived(statusMenuOpen || openPicker === 'state');

  // Pickers hand focus back to the row, not their trigger, so j/k keep working.
  const refocusRow = (event: Event) => {
    event.preventDefault();
    focusIssueRow(issue.id);
  };

  const asDate = (d: Date | string) => (d instanceof Date ? d : new Date(d));
  const rowClass = $derived(
    `${ROW_BASE_CLASS}${active ? ' bg-accent/40' : ''}${selectedVal ? ' bg-primary/10 hover:bg-primary/15' : ''}${onSelect ? ' cursor-pointer' : ''}`,
  );
</script>

<!-- The row is the tab stop and a click target (role-less div). -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  bind:this={ref}
  {...rest}
  tabindex={0}
  {...rowAttr(issue.id)}
  data-state-id={issue.stateId}
  data-active={active}
  aria-label={`${issue.key} ${issue.title}, ${issue.state.name}`}
  aria-current={active ? 'true' : undefined}
  aria-selected={selection.enabled ? selectedVal : undefined}
  onfocusin={onFocus}
  onmousedown={preventShiftSelect}
  onclick={(event) => {
    if (selectable && handleSelectionClick(selection, event, issue.id)) return;
    onSelect?.();
  }}
  class={rowClass}
>
  {#if selection.enabled && !selectable}<span aria-hidden="true" class="size-4 shrink-0"></span>{/if}
  {#if selectable}
    <SelectCheckbox
      checked={selectedVal}
      label={`Select ${issue.key}`}
      onToggle={(event) =>
        event.shiftKey ? selection.extendTo(issue.id, event.currentTarget) : selection.toggle(issue.id)}
      class={anySelectedVal ? '' : CHECKBOX_HIDDEN_CLASS}
    />
  {/if}
  {#if show.priority && !canWriteVal}<PriorityIcon priority={issue.priority} size={14} />{/if}
  {#if show.priority && canWriteVal}
    {#if openPicker === 'priority'}
      {#await import('@/lib/components/issue-pickers/priority-picker.svelte') then { default: PriorityPicker }}
        <PriorityPicker
          open
          onOpenChange={(next) => {
            if (!next) openPicker = null;
          }}
          value={issue.priority}
          onChange={(priority) => onUpdate({ priority })}
          onCloseAutoFocus={refocusRow}
        >
          {#snippet children({ props })}
            <RowButton {...props} label={m.shared_table_change_priority({ priority: PRIORITY_LABEL[issue.priority] })}>
              <PriorityIcon priority={issue.priority} size={14} />
            </RowButton>
          {/snippet}
        </PriorityPicker>
      {/await}
    {:else}
      <button
        type="button"
        tabindex={-1}
        aria-label={m.shared_table_change_priority({ priority: PRIORITY_LABEL[issue.priority] })}
        aria-haspopup="dialog"
        aria-expanded={false}
        class={ROW_BTN_CLASS}
        onclick={(event) => {
          event.stopPropagation();
          openPicker = 'priority';
        }}
      >
        <PriorityIcon priority={issue.priority} size={14} />
      </button>
    {/if}
  {/if}

  {#if show.id}
    <span class="w-16 shrink-0 font-mono text-xs text-muted-foreground">{issue.key}</span>
  {/if}

  {#if show.status && !canWriteVal}<StatusIcon type={issue.state.type} color={issue.state.color} aria-label={issue.state.name} size={14} />{/if}
  {#if show.status && canWriteVal}
    {#if statePickerOpen}
      {#await import('@/lib/components/issue-pickers/state-picker.svelte') then { default: StatePicker }}
        <StatePicker
          value={issue.stateId}
          onChange={(stateId) => onUpdate({ stateId })}
          open={statePickerOpen}
          onOpenChange={(next) => {
            if (!next) openPicker = null;
            onStatusMenuOpenChange(next);
          }}
          onCloseAutoFocus={refocusRow}
        >
          {#snippet children({ props })}
            <RowButton {...props} label={m.shared_table_change_status({ state: issue.state.name })}>
              <StatusIcon type={issue.state.type} color={issue.state.color} aria-label={issue.state.name} size={14} />
            </RowButton>
          {/snippet}
        </StatePicker>
      {/await}
    {:else}
      <button
        type="button"
        tabindex={-1}
        aria-label={m.shared_table_change_status({ state: issue.state.name })}
        aria-haspopup="dialog"
        aria-expanded={false}
        class={ROW_BTN_CLASS}
        onclick={(event) => {
          event.stopPropagation();
          openPicker = 'state';
        }}
      >
        <StatusIcon type={issue.state.type} color={issue.state.color} aria-label={issue.state.name} size={14} />
      </button>
    {/if}
  {/if}

  <span class="min-w-0 font-medium max-sm:order-last max-sm:basis-full max-sm:break-words sm:flex-1 sm:truncate sm:text-base">{issue.title}</span>

  {#if (show.subIssues || !displayVal.showSubIssues) && subIssueVal}<SubIssueChip count={subIssueVal} />{/if}
  {#if show.pullRequests && issue.latestPr}<PrBadge pr={issue.latestPr} />{/if}
  {#if show.labels && issue.labels.length > 0}<LabelChips labels={issue.labels} class="hidden md:flex" />{/if}
  {#if show.epic && issue.epicId}<EpicChip epicId={issue.epicId} class="hidden lg:inline-flex" />{/if}
  {#if show.milestone && issue.milestoneId}
    <MilestoneChip epicId={issue.epicId} milestoneId={issue.milestoneId} class="hidden lg:inline-flex" />
  {/if}
  {#if show.cycle && issue.cycleId}<CycleChip cycleId={issue.cycleId} class="hidden lg:inline-flex" />{/if}
  {#if show.estimate && issue.estimate != null}<EstimateChip scale={estimateScaleVal} value={issue.estimate} />{/if}
  {#if show.startDate && issue.startDate}<StartDateChip startDate={issue.startDate} class="hidden sm:inline-flex" />{/if}
  {#if show.dueDate && issue.dueDate}<DueDateChip dueDate={issue.dueDate} stateType={issue.state.type} />{/if}
  {#if show.followUp && issue.followUp}
    <DueDateChip dueDate={issue.followUp} stateType={issue.state.type} kind="followUp" class="hidden sm:inline-flex" />
  {/if}
  {#if show.waitingOn && issue.waitingOn}<WaitingOnChip user={issue.waitingOn} class="hidden md:inline-flex" />{/if}
  {#if show.sla && (issue.slaDueAt || issue.slaBreachedAt)}<SlaChip {issue} />{/if}

  {#if show.assignee && !canWriteVal && issue.assignee}
    <Avatar name={issue.assignee.name} src={issue.assignee.image} size={20} class="shrink-0" />
  {/if}
  {#if show.assignee && canWriteVal}
    {#if openPicker === 'assignee'}
      {#await import('@/lib/components/issue-pickers/assignee-picker.svelte') then { default: AssigneePicker }}
        <AssigneePicker
          open
          onOpenChange={(next) => {
            if (!next) openPicker = null;
          }}
          value={issue.assignee?.id ?? null}
          onChange={(assigneeId) => onUpdate({ assigneeId })}
          align="end"
          onCloseAutoFocus={refocusRow}
        >
          {#snippet children({ props })}
            <RowButton {...props} label={issue.assignee ? m.shared_table_assigned_to({ name: issue.assignee.name }) : m.shared_table_assign()}>
              {#if issue.assignee}
                <Avatar name={issue.assignee.name} src={issue.assignee.image} size={20} />
              {:else}
                <UserRoundIcon class="size-5 p-0.5 text-muted-foreground/60" />
              {/if}
            </RowButton>
          {/snippet}
        </AssigneePicker>
      {/await}
    {:else}
      <button
        type="button"
        tabindex={-1}
        aria-label={issue.assignee ? m.shared_table_assigned_to({ name: issue.assignee.name }) : m.shared_table_assign()}
        aria-haspopup="dialog"
        aria-expanded={false}
        class={ROW_BTN_CLASS}
        onclick={(event) => {
          event.stopPropagation();
          openPicker = 'assignee';
        }}
      >
        {#if issue.assignee}
          <Avatar name={issue.assignee.name} src={issue.assignee.image} size={20} />
        {:else}
          <UserRoundIcon class="size-5 p-0.5 text-muted-foreground/60" />
        {/if}
      </button>
    {/if}
  {/if}

  {#if show.created}
    {@const createdDate = asDate(issue.createdAt)}
    <time
      datetime={createdDate.toISOString()}
      title={`Created ${formatDate(createdDate, ROW_TIME_TITLE_OPTS, locale)}`}
      class="hidden w-20 shrink-0 whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground sm:block"
    >
      {relativeTime(createdDate, renderNow, locale)}
    </time>
  {/if}
  {#if show.updated}
    {@const updatedDate = asDate(issue.updatedAt)}
    <time
      datetime={updatedDate.toISOString()}
      title={`Updated ${formatDate(updatedDate, ROW_TIME_TITLE_OPTS, locale)}`}
      class="hidden w-20 shrink-0 whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground sm:block"
    >
      {relativeTime(updatedDate, renderNow, locale)}
    </time>
  {/if}
</div>
