<!-- One row of the epics list, with its context menu. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import ArchiveIcon from '@lucide/svelte/icons/archive';
  import ArchiveRestoreIcon from '@lucide/svelte/icons/archive-restore';
  import Link2Icon from '@lucide/svelte/icons/link-2';
  import TagIcon from '@lucide/svelte/icons/tag';
  import { toast } from 'svelte-sonner';

  import { copyToClipboard } from '@/lib/components/clipboard';
  import { archiveEpic, unarchiveEpic } from '@/lib/actions/epics';
  import {
    ContextMenu,
    ContextMenuCheckboxItem,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuSub,
    ContextMenuSubContent,
    ContextMenuSubTrigger,
    ContextMenuTrigger,
  } from '@/lib/components/ui/context-menu';
  import { Avatar } from '@/lib/components/ui-icons';
  import { formatDueDate } from '@/lib/dates';
  import { cn } from '@/lib/utils';
  import {
    EPIC_STATUS_LABEL,
    epicPath,
    type EpicLabelRow,
    type EpicRow,
  } from '@/lib/epic-model';
  import EpicIcon from './epic-icon.svelte';
  import EpicLabelChips from './epic-label-chips.svelte';
  import { progressPercent } from '@/lib/epic-model';
  import { swatch } from '@/lib/branding';
  import EpicStatusIcon from './epic-status-icon.svelte';
  import HealthChip from './health-chip.svelte';
  
  let {
    epic,
    labels,
    projectId,
    canWrite,
    onSetLabels,
  }: {
    epic: EpicRow;
    labels: EpicLabelRow[];
    projectId: string;
    canWrite: boolean;
    onSetLabels: (labelIds: string[]) => void;
  } = $props();

  const own = $derived(epic.labelIds ?? []);
  const href = $derived(epicPath(projectId, epic.id));

  const toggleArchive = async () => {
    const archived = epic.archivedAt;
    const action = archived ? unarchiveEpic : archiveEpic;
    const result = await action({ projectId, id: epic.id });
    if (!result.ok) toast.error(result.error);
    else toast.success(archived ? m.projects_epic_restored() : m.projects_epic_archived());
  };

  const copyLink = () => copyToClipboard(new URL(href, window.location.origin).toString(), m.projects_epic_link());
</script>

<ContextMenu>
  <ContextMenuTrigger>
    {#snippet child({ props })}
      <a
        {...props}
        {href}
        role="listitem"
        data-epic-row={epic.id}
        class={cn(
          props.class as string | undefined,
          'flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-5 text-sm outline-none transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring',
        )}
      >
        <span class="flex items-center gap-2">
          <EpicIcon color={epic.color} class="size-5" />
          <span class="ml-auto font-mono text-xs text-sub" title={m.projects_col_issues()}>
            <span class="sr-only">{m.projects_col_issues()}</span>
            {epic.progress.completed} / {epic.progress.total}
          </span>
        </span>
        <span class="font-heading text-lg font-bold tracking-tight break-words">
          {epic.name}
          {#if epic.archivedAt}<span class="text-xs text-muted-foreground">{m.projects_archived()}</span>{/if}
        </span>
        {#if own.length}<EpicLabelChips {labels} labelIds={own} max={3} class="flex-wrap" />{/if}
        <span class="mt-auto flex flex-wrap items-center gap-2 text-xs text-sub">
          <EpicStatusIcon status={epic.status} />{EPIC_STATUS_LABEL[epic.status]}
          <HealthChip health={epic.health} />
          {#if epic.targetDate}<span>{formatDueDate(epic.targetDate)}</span>{/if}
          {#if epic.lead}
            <span class="ml-auto" title={m.projects_epic_lead_title({ name: epic.lead.name })}>
              <Avatar name={epic.lead.name} src={epic.lead.image} size={20} />
            </span>
          {/if}
        </span>
        <span class="flex items-center gap-3 font-mono text-xs text-muted-foreground">
          <span class="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
            <span class="block h-full" style:background={epic.color ? swatch(epic.color) : 'var(--primary)'} style:width="{progressPercent(epic.progress)}%"></span>
          </span>
          {progressPercent(epic.progress)}%
          {#if epic.progress.points > 0}
            {m.projects_points_progress({ done: epic.progress.completedPoints, total: epic.progress.points })}
          {/if}
        </span>
      </a>
    {/snippet}
  </ContextMenuTrigger>
  <ContextMenuContent class="w-48">
    <ContextMenuItem>
      {#snippet child({ props })}
        <a {...props} {href}>{m.projects_open()}</a>
      {/snippet}
    </ContextMenuItem>
    <ContextMenuItem onSelect={copyLink}>
      <Link2Icon />
      {m.projects_copy_link()}
    </ContextMenuItem>
    {#if canWrite && labels.length > 0}
      <ContextMenuSub>
        <ContextMenuSubTrigger>
          <TagIcon />
          {m.common_labels()}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent class="max-h-72 w-48 overflow-y-auto">
          <!-- Keep the menu open to toggle several (in bits-ui, preventDefault in onSelect would also cancel the toggle). -->
          {#each labels as label (label.id)}
            <ContextMenuCheckboxItem
              checked={own.includes(label.id)}
              closeOnSelect={false}
              onCheckedChange={(checked: boolean | 'indeterminate') =>
                onSetLabels(checked ? [...own, label.id] : own.filter((id) => id !== label.id))}
            >
              <span
                aria-hidden="true"
                class="size-2 shrink-0 rounded-full"
                style="background-color: {label.color}"
              ></span>
              <span class="truncate">{label.name}</span>
            </ContextMenuCheckboxItem>
          {/each}
        </ContextMenuSubContent>
      </ContextMenuSub>
    {/if}
    {#if canWrite}
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={toggleArchive}>
        {#if epic.archivedAt}<ArchiveRestoreIcon />{:else}<ArchiveIcon />{/if}
        {epic.archivedAt ? m.projects_unarchive() : m.projects_archive()}
      </ContextMenuItem>
    {/if}
  </ContextMenuContent>
</ContextMenu>
