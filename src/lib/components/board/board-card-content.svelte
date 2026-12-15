<!--
  The card body (also the drag overlay).
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { attachmentPath } from '@/lib/attachment-utils';
  import { PRIORITY_LABEL, type IssuePatch } from '@/lib/issue-model';
  import PrBadge from '@/lib/components/issues/pr-badge.svelte';
  import MessageCircle from '@lucide/svelte/icons/message-circle';
  import UserRound from '@lucide/svelte/icons/user-round';
  import RowButton from '@/lib/components/issues/row-button.svelte';
  import { useDisplayOptions } from '@/lib/components/issues/display-options.svelte';
  import DueDateChip from '@/lib/components/issues/due-date-chip.svelte';
  import WaitingOnChip from '@/lib/components/issues/waiting-on-chip.svelte';
  import EstimateChip from '@/lib/components/issues/estimate-chip.svelte';
  import LabelChips from '@/lib/components/issues/label-chips.svelte';
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import SlaChip from '@/lib/components/sla/sla-chip.svelte';
  import { Avatar, PriorityIcon, StateIcon } from '@/lib/components/ui-icons';
  import CycleChip from '@/lib/components/views/cycle-chip.svelte';
  import EpicChip from '@/lib/components/views/epic-chip.svelte';
  import MilestoneChip from '@/lib/components/views/milestone-chip.svelte';
  import StartDateChip from '@/lib/components/views/start-date-chip.svelte';
  import SubIssueChip from '@/lib/components/views/sub-issue-chip.svelte';
  import { useSubIssueCount } from '@/lib/components/views/view-context.svelte';
  import type { IssueRow } from '@/lib/issue-model';
  import { cn } from '@/lib/utils';

  let picker = $state<'priority' | 'assignee' | null>(null);
  let { issue, onUpdate, class: className }: { issue: IssueRow; onUpdate?: (patch: IssuePatch) => void; class?: string } = $props();

  const data = useProjectData();
  const display = useDisplayOptions();
  const show = $derived(display.current.properties);
  const subIssues = useSubIssueCount(() => issue.id);
  const showSubCount = $derived(
    (show.subIssues || !display.current.showSubIssues) && subIssues.current !== null,
  );
  const pr = $derived(show.pullRequests && issue.latestPr);
  const footer = $derived(
    pr || issue.commentCount ||
      (show.labels && issue.labels.length > 0) ||
      (show.estimate && issue.estimate !== null && data.project.estimateScale !== 'none') ||
      (show.dueDate && issue.dueDate !== null) ||
      (show.followUp && issue.followUp !== null) ||

      (show.startDate && issue.startDate !== null) ||
      // SlaChip renders nothing without a deadline (and hides itself when closed).
      (show.sla && issue.slaDueAt !== null) ||
      (show.cycle && issue.cycleId !== null) ||
      (show.epic && issue.epicId !== null) ||
      (show.milestone && issue.milestoneId !== null) ||
      showSubCount,
  );
</script>

{#snippet face()}
  {#if issue.assignee}<Avatar name={issue.assignee.name} src={issue.assignee.image} />
  {:else}<UserRound class="size-5 text-muted-foreground" />{/if}
{/snippet}

<div class={cn('flex flex-col gap-2.5 rounded-lg border border-border bg-card p-4 text-sm transition-colors hover:border-input', className)}>
  <div class="flex min-h-6 items-center gap-2 text-xs text-muted-foreground">
    {#if show.priority}
      {@const label = m.shared_table_change_priority({ priority: PRIORITY_LABEL[issue.priority] })}
      {#if onUpdate && picker === 'priority'}
        {#await import('@/lib/components/issue-pickers/priority-picker.svelte') then { default: Picker }}
          <Picker open onOpenChange={v => { if (!v) picker = null; }} value={issue.priority} onChange={priority => onUpdate?.({ priority })}>
            {#snippet children({ props })}<RowButton {...props} {label}><PriorityIcon priority={issue.priority} /></RowButton>{/snippet}
          </Picker>
        {/await}
      {:else if onUpdate}
        <RowButton {label} onclick={() => picker = 'priority'}><PriorityIcon priority={issue.priority} /></RowButton>
      {:else}<PriorityIcon priority={issue.priority} />{/if}
    {/if}
    {#if show.status && display.current.groupBy !== 'state'}<StateIcon state={issue.state} size={14} />{/if}
    {#if show.id}<span class="truncate font-mono">{issue.key}</span>{/if}
    {#if show.assignee}
      {@const label = issue.assignee ? m.shared_table_assigned_to({ name: issue.assignee.name }) : m.shared_table_assign()}
      <div class="ml-auto">
        {#if onUpdate && picker === 'assignee'}
          {#await import('@/lib/components/issue-pickers/assignee-picker.svelte') then { default: Picker }}
            <Picker open align="end" onOpenChange={v => { if (!v) picker = null; }} value={issue.assignee?.id} onChange={assigneeId => onUpdate?.({ assigneeId })}>
              {#snippet children({ props })}<RowButton {...props} {label}>{@render face()}</RowButton>{/snippet}
            </Picker>
          {/await}
        {:else if onUpdate}
          <RowButton {label} onclick={() => picker = 'assignee'}>{@render face()}</RowButton>
        {:else if issue.assignee}{@render face()}{/if}
      </div>
    {/if}
  </div>
  <p class="line-clamp-3 text-[15px] leading-[1.4] font-semibold tracking-[-.015em] break-words text-card-foreground">{issue.title}</p>
  {#if issue.coverId}
    <img src={attachmentPath(issue.coverId)} loading="lazy" alt="" class="mt-1 aspect-[2.65] w-full rounded-md object-cover" />
  {/if}
  {#if show.waitingOn && issue.waitingOn}<WaitingOnChip user={issue.waitingOn} class="w-fit border-0 px-0 text-sub" />{/if}
  {#if footer}
    <div class="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {#if show.labels}<LabelChips labels={issue.labels} max={2} />{/if}
      <span class="mr-auto"></span>
      {#if issue.commentCount}<span class="inline-flex items-center gap-1"><MessageCircle size={13} />{issue.commentCount}</span>{/if}
      {#if pr}
        <PrBadge {pr} />
      {/if}
      {#if showSubCount}<SubIssueChip count={subIssues.current} />{/if}
      {#if show.estimate}<EstimateChip scale={data.project.estimateScale} value={issue.estimate} />{/if}
      {#if show.startDate}<StartDateChip startDate={issue.startDate} />{/if}
      {#if show.dueDate}<DueDateChip dueDate={issue.dueDate} stateType={issue.state.type} />{/if}
      {#if show.followUp}
        <DueDateChip dueDate={issue.followUp} stateType={issue.state.type} kind="followUp" />
      {/if}
      {#if show.sla}<SlaChip {issue} />{/if}
      {#if show.cycle}<CycleChip cycleId={issue.cycleId} />{/if}
      {#if show.epic}<EpicChip epicId={issue.epicId} />{/if}
      {#if show.milestone}<MilestoneChip epicId={issue.epicId} milestoneId={issue.milestoneId} />{/if}
    </div>
  {/if}
</div>
