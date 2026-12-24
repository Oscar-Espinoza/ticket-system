<!--
  Epic page: header (editable name), tabs Overview · Updates · Issues (`?tab=`).
  Overview = description, latest update, milestones + a property sidebar.
  Property edits are optimistic  and settle on the refreshed props.
  Issues from sibling projects (cross-project epics) get a project switcher on
  the Issues tab; only this project's issues are editable in place.
-->
<script module lang="ts">
  import type { DocumentSummary } from '@/lib/document-model';
  import type { IssueRow } from '@/lib/issue-model';
  import type {
    EpicLabelRow,
    EpicRelationRow,
    EpicRow,
    EpicUpdateRow,
    InitiativeOption,
    MilestoneRow,
    ProjectRef,
  } from '@/lib/epic-model';

  export interface EpicDetailProps {
    epic: EpicRow;
    milestones: MilestoneRow[];
    updates: EpicUpdateRow[];
    /** Active issues from every project the viewer is in (cross-project epics). */
    issues: IssueRow[];
    /** Projects of `issues` other than this one. */
    issueProjects: ProjectRef[];
    /** The project's epic labels. */
    labels: EpicLabelRow[];
    relations: EpicRelationRow[];
    /** Project docs linked to this epic. */
    documents?: DocumentSummary[];
    /** null: the project isn't in a workspace the viewer belongs to. */
    initiatives: InitiativeOption[] | null;
    workspaceSlug: string | null;
    defaultView?: string;
  }
</script>

<script lang="ts">
  import { m } from '@/lib/i18n';
  import ArchiveIcon from '@lucide/svelte/icons/archive';
  import ArchiveRestoreIcon from '@lucide/svelte/icons/archive-restore';
  import CalendarRangeIcon from '@lucide/svelte/icons/calendar-range';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
  import Link2Icon from '@lucide/svelte/icons/link-2';
  import TagIcon from '@lucide/svelte/icons/tag';
  import TargetIcon from '@lucide/svelte/icons/target';
  import UserRoundIcon from '@lucide/svelte/icons/user-round';
  import { toast } from 'svelte-sonner';

  import { copyToClipboard } from '@/lib/components/clipboard';
  import { setEpicLabels } from '@/lib/actions/epic-labels';
  import { archiveEpic, unarchiveEpic, updateEpic, type EpicInput } from '@/lib/actions/epics';
  import { setEpicInitiative } from '@/lib/actions/initiatives';
  import EditableMarkdown from '@/lib/components/editor/editable-markdown.svelte';
  import EpicDocuments from '@/lib/components/documents/epic-documents.svelte';
  import PropertyRow from '@/lib/components/issue-detail/property-row.svelte';
  import IssuesView from '@/lib/components/issues/issues-view.svelte';
  import FavoriteButton from '@/lib/components/navigation/favorite-button.svelte';
  import { useProjectData, useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import { Button } from '@/lib/components/ui/button';
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from '@/lib/components/ui/dropdown-menu';
  import { Popover, PopoverContent, PopoverTrigger } from '@/lib/components/ui/popover';
  import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/lib/components/ui/tabs';
  import ChoiceToggle from '@/lib/components/choice-toggle.svelte';
  import { setSearchParams, useSearchParams } from '@/lib/svelte/search-params.svelte';
  import { DEFAULT_EPIC_COLOR, EPIC_DESCRIPTION_MAX, EPIC_NAME_MAX, EPIC_STATUS_LABEL } from '@/lib/epic-model';
  import { initiativesPath } from '@/lib/initiative-model';
  import ColorSwatches from './color-swatches.svelte';
  import DateField from './date-field.svelte';
  import EditableName from './editable-name.svelte';
  import EpicForeignIssues from './epic-foreign-issues.svelte';
  import EpicIcon from './epic-icon.svelte';
  import EpicLabelChips from './epic-label-chips.svelte';
  import EpicLabelPicker from './epic-label-picker.svelte';
  import EpicDependencies from './epic-relations.svelte';
  import EpicStatusIcon from './epic-status-icon.svelte';
  import EpicStatusPicker from './epic-status-picker.svelte';
  import EpicUpdates from './epic-updates.svelte';
  import HealthChip from './health-chip.svelte';
  import HealthPicker from './health-picker.svelte';
  import InitiativePicker from './initiative-picker.svelte';
  import MemberPicker from './member-picker.svelte';
  import MilestonesSection from './milestones-section.svelte';
  import { mergePatch, Optimistic } from './optimistic.svelte';
  import ProgressBlock from './progress-block.svelte';
  import PropertyButton from './property-button.svelte';
  import UpdateCard from './update-card.svelte';
  
  const TABS = ['overview', 'updates', 'issues'] as const;
  type Tab = (typeof TABS)[number];

  const setParam = (name: string, value: string | null) => setSearchParams({ [name]: value });
  const setTabParam = (tab: Tab) => setParam('tab', tab === 'overview' ? null : tab);

  let {
    epic: serverEpic,
    milestones,
    updates,
    issues,
    issueProjects,
    labels,
    relations,
    documents = [],
    initiatives,
    workspaceSlug,
    defaultView,
  }: EpicDetailProps = $props();

  const data = useProjectData();
  const project = $derived(data.project);
  const canWritePermission = useProjectPermission('write');
  const isAdminPermission = useProjectPermission('admin');
  const canWrite = $derived(canWritePermission.current);
  const isAdmin = $derived(isAdminPermission.current);
  const searchParams = useSearchParams();

  const optimistic = new Optimistic(() => serverEpic, mergePatch<EpicRow>);
  const epic = $derived(optimistic.current);

  const ownIssues = $derived(issues.filter((i) => i.projectId === project.id));
  const foreignProject = $derived(
    issueProjects.find((p) => p.id === searchParams.get('project')) ?? null,
  );

  const tab: Tab = $derived.by(() => {
    const param = searchParams.get('tab');
    return TABS.includes(param as Tab)
      ? (param as Tab)
      : searchParams.get('issue')
        ? 'issues'
        : 'overview';
  });

  const save = (patch: EpicInput, shown: Partial<EpicRow>) =>
    void optimistic.save(() => updateEpic({ projectId: project.id, id: epic.id, patch }), shown);

  const setInitiative = (initiativeId: string | null) =>
    void optimistic.save(() => setEpicInitiative({ projectId: project.id, epicId: epic.id, initiativeId }), {
      initiativeId,
    });

  const setLabels = (labelIds: string[]) =>
    void optimistic.save(() => setEpicLabels({ projectId: project.id, epicId: epic.id, labelIds }), { labelIds });

  const toggleArchive = async () => {
    const archived = epic.archivedAt;
    const action = archived ? unarchiveEpic : archiveEpic;
    const done = await optimistic.save(() => action({ projectId: project.id, id: epic.id }), {
      archivedAt: archived ? null : new Date(),
    });
    if (done) toast.success(archived ? m.projects_epic_restored() : m.projects_epic_archived());
  };

  const copyLink = () => copyToClipboard(window.location.href.split('?')[0], m.projects_epic_link());

  const lead = $derived(epic.lead);
  const initiative = $derived(initiatives?.find((i) => i.id === epic.initiativeId) ?? null);
  const switcherProjects = $derived(
    [project, ...issueProjects].map(({ id, name, ticketKey }) => ({
      value: id,
      label: name,
      key: ticketKey,
      count: issues.filter((i) => i.projectId === id).length,
    })),
  );
</script>

{#snippet sidebar()}
  <aside aria-label={m.projects_epic_properties()} class="flex flex-col gap-4">
    <div class="flex flex-col gap-1">
      <PropertyRow label={m.common_status()}>
        <EpicStatusPicker disabled={!canWrite} value={epic.status} onChange={(status) => save({ status }, { status })}>
          {#snippet children({ props })}
            <PropertyButton {...props}>
              <EpicStatusIcon status={epic.status} />
              {EPIC_STATUS_LABEL[epic.status]}
            </PropertyButton>
          {/snippet}
        </EpicStatusPicker>
      </PropertyRow>
      <PropertyRow label={m.projects_health()}>
        <HealthPicker disabled={!canWrite} value={epic.health} onChange={(health) => save({ health }, { health })}>
          {#snippet children({ props })}
            <PropertyButton {...props}>
              {#if epic.health}
                <HealthChip health={epic.health} class="text-sm" />
              {:else}
                <span class="text-muted-foreground">{m.projects_no_updates()}</span>
              {/if}
            </PropertyButton>
          {/snippet}
        </HealthPicker>
      </PropertyRow>
      <PropertyRow label={m.projects_epic_lead()}>
        <MemberPicker
          disabled={!canWrite}
          value={lead?.id ?? null}
          members={data.members}
          viewerId={data.viewer.id}
          onChange={(leadId) => save({ leadId }, { lead: data.members.find((m) => m.id === leadId) ?? null })}
        >
          {#snippet children({ props })}
            <PropertyButton {...props} icon={UserRoundIcon} person={lead} empty={m.projects_no_lead()} />
          {/snippet}
        </MemberPicker>
      </PropertyRow>
      <PropertyRow label={m.common_labels()}>
        <EpicLabelPicker
          disabled={!canWrite}
          projectId={project.id}
          {labels}
          value={epic.labelIds ?? []}
          onChange={setLabels}
          canCreate={canWrite}
        >
          {#snippet children({ props })}
            <PropertyButton {...props}>
              {#if epic.labelIds?.length}
                <EpicLabelChips {labels} labelIds={epic.labelIds} max={2} class="flex-nowrap overflow-hidden" />
              {:else}
                <TagIcon class="text-muted-foreground" />
                <span class="text-muted-foreground">{m.projects_add_labels()}</span>
              {/if}
            </PropertyButton>
          {/snippet}
        </EpicLabelPicker>
      </PropertyRow>
      <PropertyRow label={m.projects_epic_start_date()}>
        <DateField
          disabled={!canWrite}
          icon={CalendarRangeIcon}
          value={epic.startDate}
          empty={m.projects_set_start()}
          clearLabel={m.projects_epic_clear_start()}
          onChange={(startDate) => save({ startDate }, { startDate })}
        />
      </PropertyRow>
      <PropertyRow label={m.projects_epic_target_date()}>
        <DateField
          disabled={!canWrite}
          value={epic.targetDate}
          empty={m.projects_set_target()}
          clearLabel={m.projects_epic_clear_target()}
          onChange={(targetDate) => save({ targetDate }, { targetDate })}
        />
      </PropertyRow>
      {#if initiatives}
        <PropertyRow label={m.projects_initiative()}>
          <InitiativePicker disabled={!canWrite} value={epic.initiativeId} {initiatives} onChange={setInitiative}>
            {#snippet children({ props })}
              <PropertyButton
                {...props}
                icon={TargetIcon}
                value={initiative?.name}
                empty={initiatives.length ? m.projects_add_to_initiative() : m.projects_no_initiatives()}
              />
            {/snippet}
          </InitiativePicker>{#if initiative && workspaceSlug}<a
              href={initiativesPath(workspaceSlug, initiative.id)}
              class="ml-1 text-xs text-muted-foreground hover:text-foreground">{m.projects_open()}</a
            >{/if}
        </PropertyRow>
      {/if}
      <PropertyRow label={m.projects_color()}>
        {#if canWrite}
          <Popover>
            <PopoverTrigger>
              {#snippet child({ props })}
                <PropertyButton {...props}>
                  <EpicIcon color={epic.color} />
                  <span class="text-muted-foreground">{m.projects_change()}</span>
                </PropertyButton>
              {/snippet}
            </PopoverTrigger>
            <PopoverContent align="start" class="w-auto p-2">
              <ColorSwatches
                value={epic.color ?? DEFAULT_EPIC_COLOR}
                onChange={(color) => save({ color }, { color })}
                class="max-w-40"
              />
            </PopoverContent>
          </Popover>
        {:else}
          <EpicIcon color={epic.color} />
        {/if}
      </PropertyRow>
    </div>
    <div class="flex flex-col gap-2 border-t border-border pt-4">
      <span class="text-xs text-muted-foreground">{m.projects_progress()}</span>
      <ProgressBlock progress={epic.progress} color={epic.color} />
    </div>
  </aside>
{/snippet}

<div class="flex min-h-0 flex-1 flex-col">
  <div class="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
    <a href={`/dashboard/projects/${project.id}/epics`} class="hover:text-foreground">{m.projects_epics()}</a>
    <ChevronRightIcon class="size-3" />
    <span class="truncate text-foreground">{epic.name}</span>
  </div>

  <div class="mb-3 flex items-start gap-2">
    <EpicIcon color={epic.color} class="mt-2 size-5" />
    <EditableName
      name={epic.name}
      label={m.projects_epic_name()}
      maxLength={EPIC_NAME_MAX}
      {canWrite}
      onSave={(name) => save({ name }, { name })}
    />
    <div class="ml-auto flex shrink-0 items-center gap-1 pt-1">
      <FavoriteButton targetType="epic" targetId={epic.id} />
      <DropdownMenu>
        <DropdownMenuTrigger>
          {#snippet child({ props })}
            <Button {...props} variant="ghost" size="icon-sm" aria-label={m.projects_epic_actions()}>
              <EllipsisIcon />
            </Button>
          {/snippet}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-48">
          <DropdownMenuItem onSelect={copyLink}>
            <Link2Icon />
            {m.projects_copy_link()}
          </DropdownMenuItem>
          {#if canWrite}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={toggleArchive}>
              {#if epic.archivedAt}<ArchiveRestoreIcon />{:else}<ArchiveIcon />{/if}
              {epic.archivedAt ? m.projects_unarchive() : m.projects_archive()}
            </DropdownMenuItem>
          {/if}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </div>

  {#if epic.archivedAt}
    <div class="mb-3 flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
      <ArchiveIcon class="size-4" />
      <span>{m.projects_epic_archived_notice()}</span>
      {#if canWrite}
        <Button size="xs" variant="outline" class="ml-auto" onclick={toggleArchive}>{m.projects_unarchive()}</Button>
      {/if}
    </div>
  {/if}

  <Tabs
    bind:value={() => tab, (value: string) => TABS.includes(value as Tab) && setTabParam(value as Tab)}
    class="flex min-h-0 flex-1 flex-col"
  >
    <TabsList variant="line" class="mb-3">
      <TabsTrigger value="overview">{m.projects_overview()}</TabsTrigger>
      <TabsTrigger value="updates">
        {m.projects_updates()}
        {#if updates.length > 0}
          <span class="text-xs text-muted-foreground tabular-nums">{updates.length}</span>
        {/if}
      </TabsTrigger>
      <TabsTrigger value="issues">
        {m.projects_issues()}
        <span class="text-xs text-muted-foreground tabular-nums">{issues.length}</span>
      </TabsTrigger>
    </TabsList>

    <TabsContent value="overview" class="min-h-0">
      <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div class="flex min-w-0 flex-col gap-8">
          <EditableMarkdown
            text={epic.description}
            maxLength={EPIC_DESCRIPTION_MAX}
            placeholder={m.projects_epic_describe_placeholder()}
            none={canWrite ? m.projects_add_description() : undefined}
            {canWrite}
            onSave={(description) => save({ description }, { description })}
          />
          {#if updates[0]}
            <section aria-labelledby="latest-update" class="flex flex-col gap-2">
              <div class="flex items-center gap-2">
                <h2 id="latest-update" class="text-sm font-medium">{m.projects_latest_update()}</h2>
                <button
                  type="button"
                  class="ml-auto text-xs text-muted-foreground hover:text-foreground"
                  onclick={() => setTabParam('updates')}
                >
                  {m.projects_all_updates()}
                </button>
              </div>
              <UpdateCard update={updates[0]} compact />
            </section>
          {/if}
          <MilestonesSection
            projectId={project.id}
            epicId={epic.id}
            {milestones}
            color={epic.color}
            {canWrite}
          />
          <EpicDependencies
            projectId={project.id}
            {epic}
            {relations}
            candidates={data.epics}
            {canWrite}
          />
          <EpicDocuments projectId={project.id} epicId={epic.id} {documents} />
        </div>
        {@render sidebar()}
      </div>
    </TabsContent>

    <TabsContent value="updates">
      <EpicUpdates
        projectId={project.id}
        epicId={epic.id}
        {updates}
        currentHealth={epic.health}
        viewer={data.viewer}
        {canWrite}
        {isAdmin}
      />
    </TabsContent>

    <!-- Mounted only while active: IssuesView registers list hotkeys and palette commands. -->
    {#if tab === 'issues'}
      <TabsContent value="issues" class="flex min-h-0 flex-1 flex-col">
        {#if issueProjects.length > 0}
          <ChoiceToggle
            label={m.projects_issues_by_project()}
            options={switcherProjects}
            value={foreignProject?.id ?? project.id}
            onChange={(id) => setParam('project', id === project.id ? null : id)}
            class="mb-3 flex-wrap"
          >
            {#snippet option({ label, key, count })}
              <span class="font-mono text-muted-foreground">{key}</span>
              <span class="max-w-40 truncate">{label}</span>
              <span class="text-muted-foreground tabular-nums">{count}</span>
            {/snippet}
          </ChoiceToggle>
        {/if}
        {#if foreignProject}
          <EpicForeignIssues
            project={foreignProject}
            issues={issues.filter((i) => i.projectId === foreignProject.id)}
          />
        {:else}
          <IssuesView issues={ownIssues} {defaultView} createDefaults={{ epicId: epic.id }} />
        {/if}
      </TabsContent>
    {/if}
  </Tabs>
</div>
