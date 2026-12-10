<!--
  One list row (`ref` is bindable). Attachments put on <IssueRow> ({@attach …},
  e.g. the list's sortable) land on the row element.
-->
<script module lang="ts">
  import type { AppLocale } from '@/lib/i18n';
  import type { IssuePatch, IssueRow as Issue } from '@/lib/issue-model';

  export interface IssueRowProps {
    issue: Issue;
    active: boolean;
    /** Controlled status picker (the list's `s` hotkey opens it). */
    statusMenuOpen: boolean;
    onStatusMenuOpenChange: (open: boolean) => void;
    onUpdate: (patch: IssuePatch) => void;
    onFocus: () => void;
    onSelect?: () => void;
    /** Optional hoisted list-level timestamp & locale to avoid per-row calls. */
    renderNow?: number;
    locale?: AppLocale;
    ref?: HTMLDivElement | null;
  }

  const ROW_TIME_TITLE_OPTS: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'medium' };
  const ROW_BASE_CLASS =
    'group flex h-9 items-center gap-3 rounded-md px-2 text-sm outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';
  const ROW_BTN_CLASS =
    '-m-1 flex shrink-0 rounded p-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring';
  const CHECKBOX_HIDDEN_CLASS = 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100';
</script>

<script lang="ts">
  import { formatDate, m } from '@/lib/i18n';
  import UserRoundIcon from '@lucide/svelte/icons/user-round';

  import { rowAttr } from '@/lib/components/issues/issue-dom';
  import { useProjectData, useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import SlaChip from '@/lib/components/sla/sla-chip.svelte';
  import { Avatar, PriorityIcon, StateIcon } from '@/lib/components/ui-icons';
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
    useIsSelected,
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
    renderNow,
    locale,
    ref = $bindable(null),
    ...rest
  }: IssueRowProps = $props();

  const data = useProjectData();
  const canWrite = useProjectPermission('write');
  const display = useDisplayOptions();
  const show = $derived(display.current.properties);
  const subIssues = useSubIssueCount(() => issue.id);
  const selection = useIssueSelection();
  const selected = useIsSelected(() => issue.id);
  const anySelected = useHasSelection();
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
    `${ROW_BASE_CLASS}${active ? ' bg-accent/40' : ''}${selected.current ? ' bg-primary/10 hover:bg-primary/15' : ''}${onSelect ? ' cursor-pointer' : ''}`,
  );
</script>

<!-- The row is the tab stop and a click target (role-less div). -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  bind:this={ref}
  {...rest}
  tabindex={0}
  {...rowAttr(issue.id)}
  data-active={active}
  aria-label={`${issue.key} ${issue.title}, ${issue.state.name}`}
  aria-current={active ? 'true' : undefined}
  aria-selected={selection.enabled ? selected.current : undefined}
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
      checked={selected.current}
      label={`Select ${issue.key}`}
      onToggle={(event) =>
        event.shiftKey ? selection.extendTo(issue.id, event.currentTarget) : selection.toggle(issue.id)}
      class={anySelected.current ? '' : CHECKBOX_HIDDEN_CLASS}
    />
  {/if}
  {#if show.priority && !canWrite.current}<PriorityIcon priority={issue.priority} size={14} />{/if}
  {#if show.priority && canWrite.current}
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

  {#if show.status && !canWrite.current}<StateIcon state={issue.state} size={14} />{/if}
  {#if show.status && canWrite.current}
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
              <StateIcon state={issue.state} size={14} />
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
        <StateIcon state={issue.state} size={14} />
      </button>
    {/if}
  {/if}

  <span class="min-w-0 flex-1 truncate">{issue.title}</span>

  {#if (show.subIssues || !display.current.showSubIssues) && subIssues.current}<SubIssueChip count={subIssues.current} />{/if}
  {#if show.labels && issue.labels.length > 0}<LabelChips labels={issue.labels} class="hidden md:flex" />{/if}
  {#if show.epic && issue.epicId}<EpicChip epicId={issue.epicId} class="hidden lg:inline-flex" />{/if}
  {#if show.milestone && issue.milestoneId}
    <MilestoneChip epicId={issue.epicId} milestoneId={issue.milestoneId} class="hidden lg:inline-flex" />
  {/if}
  {#if show.cycle && issue.cycleId}<CycleChip cycleId={issue.cycleId} class="hidden lg:inline-flex" />{/if}
  {#if show.estimate && issue.estimate != null}<EstimateChip scale={data.project.estimateScale} value={issue.estimate} />{/if}
  {#if show.startDate && issue.startDate}<StartDateChip startDate={issue.startDate} class="hidden sm:inline-flex" />{/if}
  {#if show.dueDate && issue.dueDate}<DueDateChip dueDate={issue.dueDate} stateType={issue.state.type} />{/if}
  {#if show.followUp && issue.followUp}
    <DueDateChip dueDate={issue.followUp} stateType={issue.state.type} kind="followUp" class="hidden sm:inline-flex" />
  {/if}
  {#if show.waitingOn && issue.waitingOn}<WaitingOnChip user={issue.waitingOn} class="hidden md:inline-flex" />{/if}
  {#if show.sla && (issue.slaDueAt || issue.slaBreachedAt)}<SlaChip {issue} />{/if}

  {#if show.assignee && !canWrite.current && issue.assignee}
    <Avatar name={issue.assignee.name} src={issue.assignee.image} size={20} class="shrink-0" />
  {/if}
  {#if show.assignee && canWrite.current}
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
      class="hidden w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block"
    >
      {relativeTime(createdDate, renderNow, locale)}
    </time>
  {/if}
  {#if show.updated}
    {@const updatedDate = asDate(issue.updatedAt)}
    <time
      datetime={updatedDate.toISOString()}
      title={`Updated ${formatDate(updatedDate, ROW_TIME_TITLE_OPTS, locale)}`}
      class="hidden w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block"
    >
      {relativeTime(updatedDate, renderNow, locale)}
    </time>
  {/if}
</div>
