<script lang="ts">
  import { m } from '@/lib/i18n';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SearchXIcon from '@lucide/svelte/icons/search-x';
  import TargetIcon from '@lucide/svelte/icons/target';

  import EpicProgress from '@/lib/components/epics/epic-progress.svelte';
  import ChoiceToggle from '@/lib/components/choice-toggle.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { Avatar, EmptyState } from '@/lib/components/ui-icons';
  import { formatDueDate } from '@/lib/dates';
  import type { IssueUser } from '@/lib/issue-model';
  import { walkRowsHotkeys } from '@/lib/svelte/hotkeys.svelte';
  import { registerPaletteCommands } from '@/lib/svelte/palette-commands.svelte';
  import { once } from '@/lib/svelte/once.svelte';
  import { setSearchParams, useSearchParams } from '@/lib/svelte/search-params.svelte';
  import {
    INITIATIVE_STATUSES,
    INITIATIVE_STATUS_LABEL,
    initiativesPath,
    type InitiativeRow,
    type InitiativeStatus,
  } from '@/lib/initiative-model';
  import InitiativeStatusIcon from './initiative-status-icon.svelte';

  type FilterId = 'all' | InitiativeStatus;
  const FILTERS: FilterId[] = ['all', ...INITIATIVE_STATUSES];
  const isFilter = (value: string | null): value is FilterId => FILTERS.includes(value as FilterId);

  let {
    workspace,
    initiatives,
    members,
    viewerId,
  }: {
    workspace: { id: string; slug: string; name: string };
    initiatives: InitiativeRow[];
    members: IssueUser[];
    viewerId: string;
  } = $props();

  const searchParams = useSearchParams();
  const filter: FilterId = $derived.by(() => {
    const param = searchParams.get('status');
    return isFilter(param) ? param : 'all';
  });
  let creating = $state(false);
  const createOpened = once(() => creating);

  const setFilter = (value: FilterId) => setSearchParams({ status: value === 'all' ? null : value });

  $effect(() =>
    registerPaletteCommands([
      {
        id: 'new-initiative',
        label: m.projects_initiative_new_palette(),
        section: m.projects_initiatives_section(),
        keywords: ['create', 'goal'],
        run: () => (creating = true),
      },
    ]),
  );

  $effect(() =>
    walkRowsHotkeys('[data-initiative-row]', m.projects_initiatives_section(), m.projects_hotkey_next_initiative(), m.projects_hotkey_prev_initiative()),
  );

  const withStatus = (status: FilterId) =>
    status === 'all' ? initiatives : initiatives.filter((i) => i.status === status);
  const shown = $derived(withStatus(filter));
</script>

{#snippet newInitiative()}
  <Button size="sm" onclick={() => (creating = true)}>
    <PlusIcon />
    {m.projects_initiative_new()}
  </Button>
{/snippet}

<div class="flex min-h-full flex-col">
  <div class="mb-1 text-xs text-muted-foreground">
    <a href={`/dashboard/workspaces/${workspace.slug}`} class="hover:text-foreground">
      {workspace.name}
    </a>
  </div>
  <h1 class="mb-4 text-xl font-medium">{m.projects_initiatives()}</h1>
  <div class="mb-3 flex flex-wrap items-center gap-2">
    <ChoiceToggle
      label={m.projects_initiatives_filter_by_status()}
      options={FILTERS.map((f) => ({
        value: f,
        label: f === 'all' ? m.projects_filter_all() : INITIATIVE_STATUS_LABEL[f],
        count: withStatus(f).length,
      }))}
      value={filter}
      onChange={setFilter}
    />
    <div class="ml-auto">{@render newInitiative()}</div>
  </div>

  {#if initiatives.length === 0}
    <EmptyState
      title={m.projects_initiatives_empty_title()}
      description={m.projects_initiatives_empty_desc()}
      action={newInitiative}
    >
      {#snippet icon()}<TargetIcon />{/snippet}
    </EmptyState>
  {:else if shown.length === 0}
    <EmptyState
      title={m.projects_initiatives_here_title()}
      description={m.projects_initiatives_none_status({ status: INITIATIVE_STATUS_LABEL[filter as InitiativeStatus]?.toLowerCase() })}
    >
      {#snippet icon()}<SearchXIcon />{/snippet}
      {#snippet action()}
        <Button size="sm" variant="outline" onclick={() => setFilter('all')}>{m.projects_show_all()}</Button>
      {/snippet}
    </EmptyState>
  {:else}
    <div role="list" aria-label={m.projects_initiatives()} class="flex flex-col border-t border-border">
      {#each shown as initiative (initiative.id)}
        <!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role -->
        <a
          href={initiativesPath(workspace.slug, initiative.id)}
          role="listitem"
          data-initiative-row={initiative.id}
          class="flex min-h-10 items-center gap-3 border-b border-border px-3 py-1.5 text-sm outline-none hover:bg-accent/50 focus-visible:bg-accent"
        >
          <TargetIcon class="size-4 shrink-0 text-muted-foreground" />
          <span class="min-w-0 flex-1 truncate font-medium">{initiative.name}</span>
          <span class="hidden w-12 text-xs text-muted-foreground tabular-nums sm:block">
            {m.projects_label_epic_count({ count: initiative.epicCount })}
          </span>
          <span
            class="hidden w-6 md:block"
            title={initiative.owner ? m.projects_initiative_owner_title({ name: initiative.owner.name }) : m.projects_initiative_no_owner()}
          >
            {#if initiative.owner}
              <Avatar name={initiative.owner.name} src={initiative.owner.image} size={20} />
            {/if}
          </span>
          <span class="hidden w-20 text-xs text-muted-foreground md:block">
            {initiative.targetDate ? formatDueDate(initiative.targetDate) : ''}
          </span>
          <span class="flex w-24 items-center gap-1.5 text-xs text-muted-foreground">
            <InitiativeStatusIcon status={initiative.status} />
            {INITIATIVE_STATUS_LABEL[initiative.status]}
          </span>
          <EpicProgress progress={initiative.progress} class="w-24" />
        </a>
      {/each}
    </div>
  {/if}
  {#if createOpened.current}
    {#await import('./create-initiative-dialog.svelte') then { default: CreateInitiativeDialog }}
      <CreateInitiativeDialog
        bind:open={creating}
        onOpenChange={(next) => (creating = next)}
        workspaceId={workspace.id}
        slug={workspace.slug}
        {members}
        {viewerId}
      />
    {/await}
  {/if}
</div>
