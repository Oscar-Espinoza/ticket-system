<!--
  Create (no `cycle`) or edit. `suggested` pre-fills new cycles' dates — the
  day after the latest cycle, for the project's duration. Mounted only while open.
-->
<script module lang="ts">
  import type { CycleLike } from '@/lib/cycle-utils';

  export interface EditableCycle extends CycleLike {
    id: string;
    description?: string | null;
  }
</script>

<script lang="ts">
  import { m } from '@/lib/i18n';
  import { goto } from '$app/navigation';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { createCycle, updateCycle } from '@/lib/actions/cycles';
  import { projectHref } from '@/lib/components/app-shell/routes';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { DAY_MS, cycleName, lastDay, toDateInput } from '@/lib/cycle-utils';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  let {
    projectId,
    cycle,
    suggested,
    onClose,
  }: {
    projectId: string;
    cycle?: EditableCycle;
    suggested?: { startsAt: Date; endsAt: Date };
    onClose: () => void;
  } = $props();

  const initial = untrack(() => {
    // Two weeks from today when the caller has no suggestion.
    const twoWeeks = { startsAt: new Date(), endsAt: new Date(Date.now() + 14 * DAY_MS) };
    const base = cycle ?? suggested ?? twoWeeks;
    return {
      name: cycle?.name ?? '',
      description: cycle?.description ?? '',
      startDate: toDateInput(base.startsAt),
      endDate: toDateInput(lastDay(base)),
    };
  });
  const form = new FormRunner();
  let name = $state(initial.name);
  let description = $state(initial.description);
  let startDate = $state(initial.startDate);
  let endDate = $state(initial.endDate);
  const datesLocked = $derived(!!cycle?.completedAt);

  async function submit() {
    const input = { projectId, name, description, startDate, endDate };
    const result = await form.submit(() => (cycle ? updateCycle({ ...input, cycleId: cycle.id }) : createCycle(input)));
    if (!result) return;
    toast.success(cycle ? m.projects_cycle_updated() : m.projects_cycle_created());
    onClose();
    if (!cycle) void goto(projectHref(projectId, `cycles/${result.cycleId}`));
  }
</script>

<FormDialog
  {form}
  {onClose}
  title={cycle ? m.projects_cycle_edit_title({ name: cycleName(cycle) }) : m.projects_cycle_new()}
  description={cycle ? m.projects_cycle_form_edit_desc() : m.projects_cycle_form_new_desc()}
  submit={cycle ? m.common_save() : m.projects_cycle_create()}
  onSubmit={submit}
  novalidate
  inProject
>
  <TextField
    {form}
    field="name"
    label={m.common_name()}
    hint={m.projects_cycle_name_hint()}
    bind:value={name}
    maxlength={80}
    placeholder={cycle ? m.projects_cycle_number({ number: cycle.number }) : m.projects_cycle_name_placeholder()}
    autofocus
  />
  <div class="grid grid-cols-2 gap-3">
    <TextField
      {form}
      field="startDate"
      label={m.projects_cycle_start_date()}
      type="date"
      bind:value={startDate}
      required
      disabled={datesLocked}
    />
    <TextField
      {form}
      field="endDate"
      label={m.projects_cycle_end_date()}
      type="date"
      bind:value={endDate}
      min={startDate}
      required
      disabled={datesLocked}
    />
  </div>
  <TextField
    {form}
    field="description"
    label={m.common_description()}
    bind:value={description}
    multiline
    maxlength={500}
    rows={3}
    placeholder={m.projects_cycle_description_placeholder()}
  />
</FormDialog>
