<!--
  Editor dialog for a recurring issue: title, description, cadence, default
  properties, due offset, with a preview of the next runs.
-->
<script lang="ts">
  import { m, dateFormat } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { createRecurringIssue, updateRecurringIssue } from '@/lib/actions/recurring';
  import PropertyChips from '@/lib/components/productivity/property-chips.svelte';
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import Field from '@/lib/components/settings/field.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';
  import { ToggleGroup, ToggleGroupItem } from '@/lib/components/ui/toggle-group';
  import type { IssuePatch } from '@/lib/issue-model';
  import { toDateInput } from '@/lib/cycle-utils';
  import {
    DUE_IN_DAYS_MAX,
    FREQUENCIES,
    FREQUENCY_LABEL,
    INTERVAL_MAX,
    describeSchedule,
    formatRunDay,
    normalizeSchedule,
    upcomingRuns,
    type Frequency,
    type RecurringIssue,
    type RecurringSchedule,
  } from '@/lib/recurring-schedule';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import { defaultsToPatch } from './recurring-defaults';

  const PREVIEW_RUNS = 5;
  /** Monday first, as in the rest of the week pickers. */
  const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const unitWord = (f: Frequency, count: number) =>
    ({
      daily: m.projects_recurring_unit_daily,
      weekly: m.projects_recurring_unit_weekly,
      monthly: m.projects_recurring_unit_monthly,
    })[f]({ count });
  // 2024-01-07 is a Sunday, matching WEEKDAYS order.
  const weekdayName = (d: number) =>
    dateFormat({ weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 7 + d)));
  const weekdayInitials = (d: number) => {
    const name = weekdayName(d);
    return (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 2);
  };
  const frequencyItems = FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }));
  const dayItems = Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: String(i + 1) }));

  let {
    projectId,
    item,
    open,
    onClose,
  }: {
    projectId: string;
    /** null = new schedule. */
    item: RecurringIssue | null;
    open: boolean;
    onClose: () => void;
  } = $props();

  const data = useProjectData();
  const uid = $props.id();
  // Seeded once; the parent remounts the editor per item ({#key}), like useState.
  const seed = untrack(() => item);
  const today = toDateInput(Date.now());
  let title = $state(seed?.title ?? '');
  let description = $state(seed?.description ?? '');
  let freq = $state<Frequency>(seed?.schedule.freq ?? 'weekly');
  let every = $state(String(seed?.schedule.interval ?? 1));
  let weekdays = $state<number[]>(seed?.schedule.weekdays ?? [new Date().getUTCDay()]);
  let dayOfMonth = $state(seed?.schedule.dayOfMonth ?? new Date().getUTCDate());
  let start = $state(seed?.schedule.start ?? today);
  let properties = $state<IssuePatch>(seed ? defaultsToPatch(seed.data, data) : {});
  let dueInDays = $state(seed?.data.dueInDays != null ? String(seed.data.dueInDays) : '');
  const form = new FormRunner();

  const schedule: RecurringSchedule = $derived({
    freq,
    interval: Number(every),
    start,
    ...(freq === 'weekly' ? { weekdays: [...weekdays] } : {}),
    ...(freq === 'monthly' ? { dayOfMonth } : {}),
  });
  const parsed = $derived(normalizeSchedule(schedule));
  const preview = $derived(
    parsed.ok
      ? upcomingRuns(parsed.schedule, Math.max(Date.parse(today), Date.parse(start)), PREVIEW_RUNS)
      : [],
  );

  async function submit() {
    const due = dueInDays.trim() === '' ? null : Number(dueInDays);
    const input = {
      projectId,
      title,
      description,
      schedule,
      data: {
        stateId: properties.stateId,
        priority: properties.priority,
        assigneeId: properties.assigneeId ?? null,
        waitingOnId: properties.waitingOnId ?? null,
        labelIds: properties.labelIds ? [...properties.labelIds] : [],
        estimate: properties.estimate ?? null,
        dueInDays: due,
      },
    };
    const done = await form.submit(() =>
      item ? updateRecurringIssue({ ...input, id: item.id }) : createRecurringIssue(input),
    );
    if (!done) return;
    toast.success(item ? m.projects_recurring_updated() : m.projects_recurring_created());
    onClose();
  }
</script>

<FormDialog
  {form}
  {open}
  {onClose}
  title={item ? m.projects_recurring_edit() : m.projects_recurring_new()}
  description={m.projects_recurring_editor_desc()}
  submit={item ? m.common_save() : m.projects_recurring_create()}
  onSubmit={submit}
  disabled={!title.trim() || !parsed.ok}
  class="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
>
  <TextField
    {form}
    field="title"
    label={m.projects_recurring_title()}
    bind:value={title}
    placeholder={m.projects_recurring_title_placeholder()}
    maxlength={200}
    autofocus
  />
  <TextField
    {form}
    field="description"
    label={m.common_description()}
    bind:value={description}
    placeholder={m.projects_recurring_description_placeholder()}
    multiline
    rows={4}
  />

  <fieldset class="flex flex-col gap-3">
    <legend class="mb-1.5 text-sm font-medium">{m.projects_recurring_repeat()}</legend>
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <SelectMenu
        class="w-32"
        options={frequencyItems}
        value={freq}
        onChange={(next) => {
          freq = next;
          every = String(Math.min(Number(every) || 1, INTERVAL_MAX[next]));
        }}
        aria-label={m.projects_recurring_frequency()}
      />
      <span class="text-muted-foreground">{m.projects_recurring_every()}</span>
      <!-- One-way value + oninput keeps the raw string (bind:value would coerce). -->
      <Input
        type="number"
        inputmode="numeric"
        min={1}
        max={INTERVAL_MAX[freq]}
        value={every}
        oninput={(e: Event & { currentTarget: HTMLInputElement }) => (every = e.currentTarget.value)}
        class="h-8 w-16 tabular-nums"
        aria-label={m.projects_recurring_every_aria({ unit: unitWord(freq, 2) })}
      />
      <span class="text-muted-foreground">{unitWord(freq, Number(every))}</span>
    </div>
    {#if freq === 'weekly'}
      <ToggleGroup
        type="multiple"
        variant="outline"
        size="sm"
        spacing={1}
        bind:value={() => weekdays.map(String), (values: string[]) => (weekdays = values.map(Number))}
        aria-label={m.projects_recurring_weekdays()}
      >
        {#each WEEK_ORDER as d (d)}
          <ToggleGroupItem value={String(d)} aria-label={weekdayName(d)} class="w-10 text-xs">
            {weekdayInitials(d)}
          </ToggleGroupItem>
        {/each}
      </ToggleGroup>
    {/if}
    {#if freq === 'monthly'}
      <div class="flex items-center gap-2 text-sm">
        <span class="text-muted-foreground">{m.projects_recurring_on_day()}</span>
        <SelectMenu
          class="w-20"
          options={dayItems}
          bind:value={dayOfMonth}
          aria-label={m.projects_recurring_day_of_month()}
        />
        {#if dayOfMonth > 28}
          <span class="text-xs text-muted-foreground">{m.projects_recurring_short_months()}</span>
        {/if}
      </div>
    {/if}
    <div class="flex items-center gap-2 text-sm">
      <Label for="{uid}-start" class="font-normal text-muted-foreground">{m.projects_recurring_starting()}</Label>
      <Input id="{uid}-start" type="date" bind:value={start} class="h-8 w-40" />
    </div>
    <div class="rounded-md bg-muted/40 px-3 py-2 text-xs" aria-live="polite">
      {#if parsed.ok}
        <span class="font-medium">{describeSchedule(parsed.schedule)}.</span>{' '}<span
          class="text-muted-foreground"
        >
          {m.projects_recurring_next({ runs: preview.map((d) => formatRunDay(d)).join(' · ') || m.projects_recurring_next_none() })}
        </span>
      {:else}
        <span class="text-destructive">{parsed.error}</span>
      {/if}
    </div>
  </fieldset>

  <div class="flex flex-col gap-1.5">
    <span class="text-sm font-medium">{m.projects_properties()}</span>
    <PropertyChips
      value={properties}
      onChange={(patch) => (properties = { ...properties, ...patch })}
      showDueDate={false}
    />
  </div>
  <Field {form} field="dueInDays" label={m.projects_recurring_due()} hint={m.projects_recurring_due_hint()}>
    {#snippet children(control)}
      <div class="flex items-center gap-2 text-sm">
        <Input
          {...control}
          type="number"
          inputmode="numeric"
          min={0}
          max={DUE_IN_DAYS_MAX}
          value={dueInDays}
          oninput={(e: Event & { currentTarget: HTMLInputElement }) => (dueInDays = e.currentTarget.value)}
          placeholder="—"
          class="h-8 w-20 tabular-nums"
        />
        <span class="text-muted-foreground">{m.projects_recurring_due_after()}</span>
      </div>
    {/snippet}
  </Field>
</FormDialog>
