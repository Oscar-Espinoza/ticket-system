<!--
  Initiative page: editable name / description, property sidebar, linked
  epics (add / remove — each relink is authorized against the epic's project)
  and a read-only mini timeline of those epics.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import Trash2Icon from '@lucide/svelte/icons/trash-2';
  import UserRoundIcon from '@lucide/svelte/icons/user-round';
  import XIcon from '@lucide/svelte/icons/x';
  import { goto } from '$app/navigation';
  import { toast } from 'svelte-sonner';

  import {
    deleteInitiative,
    setEpicInitiative,
    updateInitiative,
    type InitiativeInput,
  } from '@/lib/actions/initiatives';
  import DateField from '@/lib/components/epics/date-field.svelte';
  import EditableName from '@/lib/components/epics/editable-name.svelte';
  import EpicIcon from '@/lib/components/epics/epic-icon.svelte';
  import EpicProgress from '@/lib/components/epics/epic-progress.svelte';
  import EpicStatusIcon from '@/lib/components/epics/epic-status-icon.svelte';
  import HealthChip from '@/lib/components/epics/health-chip.svelte';
  import MemberPicker from '@/lib/components/epics/member-picker.svelte';
  import { Optimistic } from '@/lib/components/epics/optimistic.svelte';
  import ProgressBlock from '@/lib/components/epics/progress-block.svelte';
  import PropertyButton from '@/lib/components/epics/property-button.svelte';
  import EditableMarkdown from '@/lib/components/editor/editable-markdown.svelte';
  import PropertyRow from '@/lib/components/issue-detail/property-row.svelte';
  import FavoriteButton from '@/lib/components/navigation/favorite-button.svelte';
  import Timeline, { ZOOMS, type Zoom } from '@/lib/components/roadmap/timeline.svelte';
  import { Button } from '@/lib/components/ui/button';
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from '@/lib/components/ui/dropdown-menu';
  import ChoiceToggle from '@/lib/components/choice-toggle.svelte';
  import { EmptyState } from '@/lib/components/ui-icons';
  import { formatDueDate } from '@/lib/dates';
  import { EPIC_STATUS_LABEL, epicPath } from '@/lib/epic-model';
  import {
    INITIATIVE_DESCRIPTION_MAX,
    INITIATIVE_NAME_MAX,
    INITIATIVE_STATUS_LABEL,
    initiativesPath,
    type InitiativeDetail as Detail,
    type InitiativeRow,
  } from '@/lib/initiative-model';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';
  import AddEpicPicker from './add-epic-picker.svelte';
  import InitiativeStatusIcon from './initiative-status-icon.svelte';
  import InitiativeStatusPicker from './initiative-status-picker.svelte';

  let {
    workspace,
    detail,
    viewerId,
    canDelete,
  }: {
    workspace: { id: string; slug: string; name: string };
    detail: Detail;
    viewerId: string;
    canDelete: boolean;
  } = $props();

  const optimistic = new Optimistic(
    () => detail,
    (current: Detail, change: { patch?: Partial<InitiativeRow>; unlinked?: string }) => ({
      ...current,
      initiative: { ...current.initiative, ...change.patch },
      epics: current.epics.filter((epic) => epic.id !== change.unlinked),
    }),
  );
  const initiative = $derived(optimistic.current.initiative);
  const epics = $derived(optimistic.current.epics);
  let zoom = $state<Zoom>('months');
  let confirmDelete = $state(false);
  const members = $derived(detail.members);

  const save = (patch: InitiativeInput, shown: Partial<InitiativeRow>) =>
    void optimistic.save(() => updateInitiative({ workspaceId: workspace.id, id: initiative.id, patch }), {
      patch: shown,
    });

  const link = (epicId: string, projectId: string) =>
    void optimistic.save(() => setEpicInitiative({ projectId, epicId, initiativeId: initiative.id }));

  const unlink = (epicId: string, projectId: string) =>
    void optimistic.save(() => setEpicInitiative({ projectId, epicId, initiativeId: null }), { unlinked: epicId });

  const remove = async () => {
    // Kept from before: the refresh finds no initiative and unmounts this page, props included.
    const { slug } = workspace;
    if (!(await optimistic.save(() => deleteInitiative({ workspaceId: workspace.id, id: initiative.id })))) return;
    toast.success(m.projects_initiative_deleted());
    void goto(initiativesPath(slug));
  };

  const owner = $derived(initiative.owner);
  const dated = $derived(epics.filter((epic) => epic.startDate || epic.targetDate));
  const milestonesByEpic = $derived.by(() => {
    const map = new Map<string, Detail['milestones']>();
    for (const milestone of detail.milestones) {
      map.set(milestone.epicId, [...(map.get(milestone.epicId) ?? []), milestone]);
    }
    return map;
  });
  const timelineItems = $derived(
    dated.map((epic) => ({
      id: epic.id,
      name: epic.name,
      color: epic.color,
      status: epic.status,
      startDate: epic.startDate,
      targetDate: epic.targetDate,
      progress: epic.progress,
      href: epicPath(epic.projectId, epic.id),
      meta: epic.projectKey,
      milestones: milestonesByEpic.get(epic.id) ?? [],
      editable: false,
    })),
  );
</script>

{#snippet sidebar()}
  <aside aria-label={m.projects_initiative_properties()} class="flex flex-col gap-4">
    <div class="flex flex-col gap-1">
      <PropertyRow label={m.common_status()}>
        <InitiativeStatusPicker
          value={initiative.status}
          onChange={(status) => save({ status }, { status })}
        >
          {#snippet children({ props })}
            <PropertyButton {...props}>
              <InitiativeStatusIcon status={initiative.status} />
              {INITIATIVE_STATUS_LABEL[initiative.status]}
            </PropertyButton>
          {/snippet}
        </InitiativeStatusPicker>
      </PropertyRow>
      <PropertyRow label={m.projects_initiative_owner()}>
        <MemberPicker
          value={owner?.id ?? null}
          {members}
          {viewerId}
          placeholder={m.projects_initiative_set_owner()}
          noneLabel={m.projects_initiative_no_owner()}
          onChange={(ownerId) =>
            save({ ownerId }, { owner: members.find((m) => m.id === ownerId) ?? null })}
        >
          {#snippet children({ props })}
            <PropertyButton {...props} icon={UserRoundIcon} person={owner} empty={m.projects_initiative_no_owner()} />
          {/snippet}
        </MemberPicker>
      </PropertyRow>
      <PropertyRow label={m.projects_epic_target_date()}>
        <DateField
          value={initiative.targetDate}
          empty={m.projects_set_target()}
          clearLabel={m.projects_epic_clear_target()}
          onChange={(targetDate) => save({ targetDate }, { targetDate })}
        />
      </PropertyRow>
    </div>
    <div class="flex flex-col gap-2 border-t border-border pt-4">
      <span class="text-xs text-muted-foreground">
        {m.projects_progress_epic_count({ count: epics.length })}
      </span>
      <ProgressBlock progress={initiative.progress} />
    </div>
  </aside>
{/snippet}

{#snippet noEpicsIcon()}<PlusIcon />{/snippet}

<div class="flex min-h-full flex-col">
  <div class="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
    <a href={`/dashboard/workspaces/${workspace.slug}`} class="hover:text-foreground">
      {workspace.name}
    </a>
    <ChevronRightIcon class="size-3" />
    <a href={initiativesPath(workspace.slug)} class="hover:text-foreground">{m.projects_initiatives()}</a>
  </div>

  <div class="mb-4 flex items-start gap-2">
    <EditableName
      name={initiative.name}
      label={m.projects_initiative_name()}
      maxLength={INITIATIVE_NAME_MAX}
      onSave={(name) => save({ name }, { name })}
    />
    <div class="ml-auto flex shrink-0 items-center gap-1 pt-1">
      <FavoriteButton targetType="initiative" targetId={initiative.id} />
      {#if canDelete}
        <DropdownMenu>
          <DropdownMenuTrigger>
            {#snippet child({ props })}
              <Button {...props} variant="ghost" size="icon-sm" aria-label={m.projects_initiative_actions()}>
                <EllipsisIcon />
              </Button>
            {/snippet}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem variant="destructive" onSelect={() => (confirmDelete = true)}>
              <Trash2Icon />
              {m.projects_initiative_delete()}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      {/if}
    </div>
  </div>

  <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_16rem]">
    <div class="flex min-w-0 flex-col gap-8">
      <EditableMarkdown
        text={initiative.description}
        maxLength={INITIATIVE_DESCRIPTION_MAX}
        edit={m.projects_edit_description()}
        cornerEdit={false}
        onSave={(description) => save({ description }, { description })}
      />

      <section aria-labelledby="linked-epics" class="flex flex-col gap-2">
        <div class="flex items-center gap-2">
          <h2 id="linked-epics" class="text-sm font-medium">{m.projects_epics()}</h2>
          <span class="text-xs text-muted-foreground tabular-nums">{epics.length}</span>
          <AddEpicPicker candidates={detail.candidates} onPick={link}>
            {#snippet children({ props })}
              <Button
                {...props}
                variant="ghost"
                size="xs"
                class="ml-auto"
                disabled={detail.candidates.length === 0}
              >
                <PlusIcon />
                {m.projects_add_epic()}
              </Button>
            {/snippet}
          </AddEpicPicker>
        </div>
        {#if epics.length === 0}
          <EmptyState
            icon={noEpicsIcon}
            title={m.projects_no_epics_linked()}
            description={detail.candidates.length > 0
              ? m.projects_no_epics_linked_add()
              : m.projects_no_epics_linked_none()}
            class="rounded-md border border-border py-8"
          />
        {:else}
          <div role="list" class="flex flex-col rounded-md border border-border">
            {#each epics as epic (epic.id)}
              <div
                role="listitem"
                class="group flex min-h-10 items-center gap-3 border-b border-border px-3 py-1 text-sm last:border-b-0"
              >
                <a
                  href={epicPath(epic.projectId, epic.id)}
                  class="flex min-w-0 flex-1 items-center gap-2 outline-none hover:underline focus-visible:underline"
                >
                  <EpicIcon color={epic.color} />
                  <span class="truncate font-medium">{epic.name}</span>
                  <span class="shrink-0 font-mono text-[10px] text-muted-foreground">
                    {epic.projectKey}
                  </span>
                </a>
                <span class="hidden w-20 md:block">
                  <HealthChip health={epic.health} />
                </span>
                <span class="hidden w-16 text-xs text-muted-foreground md:block">
                  {epic.targetDate ? formatDueDate(epic.targetDate) : ''}
                </span>
                <span class="hidden w-24 items-center gap-1.5 text-xs text-muted-foreground sm:flex">
                  <EpicStatusIcon status={epic.status} />
                  <span class="truncate">{EPIC_STATUS_LABEL[epic.status]}</span>
                </span>
                <EpicProgress progress={epic.progress} color={epic.color} class="w-20" />
                {#if epic.canEdit}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={m.projects_remove_epic_from_initiative({ name: epic.name })}
                    title={m.projects_remove_from_initiative()}
                    class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    onclick={() => unlink(epic.id, epic.projectId)}
                  >
                    <XIcon />
                  </Button>
                {:else}
                  <span class="size-6"></span>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </section>

      {#if dated.length > 0}
        <section aria-labelledby="initiative-timeline" class="flex flex-col gap-2">
          <div class="flex items-center gap-2">
            <h2 id="initiative-timeline" class="text-sm font-medium">{m.projects_timeline()}</h2>
            <ChoiceToggle
              label={m.projects_zoom()}
              options={ZOOMS}
              value={zoom}
              onChange={(next) => (zoom = next)}
              class="ml-auto"
            />
          </div>
          <Timeline {zoom} items={timelineItems} />
        </section>
      {/if}
    </div>
    {@render sidebar()}
  </div>

  <ConfirmDialog
    bind:open={confirmDelete}
    title={m.projects_initiative_delete_title({ name: initiative.name })}
    description={m.projects_initiative_delete_desc()}
    confirm={m.common_delete()}
    onConfirm={remove}
    size="default"
  />
</div>
