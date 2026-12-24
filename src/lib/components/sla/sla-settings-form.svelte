<!--
  Settings → SLAs: a response target per priority (empty = no SLA) and a way
  to re-apply the saved policy to issues that are already open.
-->
<script lang="ts">
  import Access from '@/lib/components/settings/access-link.svelte';
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { actionErrorText } from '@/lib/action-errors';
  import { applySlaPolicyToOpenIssues, updateSlaPolicy } from '@/lib/actions/sla';
  import { Button } from '@/lib/components/ui/button';
  import { Input } from '@/lib/components/ui/input';
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/lib/components/ui/select';
  import { Separator } from '@/lib/components/ui/separator';
  import { PriorityIcon } from '@/lib/components/ui-icons';
  import { PRIORITY_LABEL } from '@/lib/issue-model';
  import { SLA_MAX_HOURS, SLA_PRIORITIES, type SlaPolicy, type SlaPriority } from '@/lib/sla';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';

  type Unit = 'hours' | 'days';
  type Row = { amount: string; unit: Unit };
  type Rows = Record<SlaPriority, Row>;

  let { projectId, initial, canEdit }: { projectId: string; initial: SlaPolicy; canEdit: boolean } = $props();

  const UNIT_ITEMS = [
    { value: 'hours', label: m.projects_sla_unit_hours() },
    { value: 'days', label: m.projects_sla_unit_days() },
  ];

  function toRows(policy: SlaPolicy): Rows {
    const rows = {} as Rows;
    for (const priority of SLA_PRIORITIES) {
      const hours = policy[priority];
      rows[priority] =
        hours === undefined
          ? { amount: '', unit: 'hours' }
          : hours % 24 === 0
            ? { amount: String(hours / 24), unit: 'days' }
            : { amount: String(hours), unit: 'hours' };
    }
    return rows;
  }

  /** Rows → policy, or the first problem. */
  function toPolicy(rows: Rows): { policy: SlaPolicy } | { error: string } {
    const policy: SlaPolicy = {};
    for (const priority of SLA_PRIORITIES) {
      const { amount, unit } = rows[priority];
      if (!amount.trim()) continue;
      const value = Number(amount);
      const hours = unit === 'days' ? value * 24 : value;
      if (!Number.isInteger(value) || hours < 1 || hours > SLA_MAX_HOURS) {
        return {
          error: m.projects_sla_error_number({
            priority: PRIORITY_LABEL[priority],
            unit: unit === 'days' ? m.projects_sla_unit_days() : m.projects_sla_unit_hours(),
          }),
        };
      }
      policy[priority] = hours;
    }
    return { policy };
  }

  const samePolicy = (a: SlaPolicy, b: SlaPolicy) => SLA_PRIORITIES.every((priority) => a[priority] === b[priority]);

  // useState initializers: seeded once from `initial`.
  let rows = $state.raw<Rows>(untrack(() => toRows(initial)));
  let saved = $state.raw<SlaPolicy>(untrack(() => initial));
  let confirming = $state(false);
  const request = new ActionRunner();

  const parsed = $derived(toPolicy(rows));
  const dirty = $derived('policy' in parsed ? !samePolicy(parsed.policy, saved) : true);
  const disabled = $derived(!canEdit || request.pending);
  const hasTargets = $derived(SLA_PRIORITIES.some((p) => saved[p] !== undefined));

  const set = (priority: SlaPriority, patch: Partial<Row>) => {
    rows = { ...rows, [priority]: { ...rows[priority], ...patch } };
  };

  let failure = $state<string>();
  let forbidden = $state(false);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    failure = undefined;
    forbidden = false;
    const current = parsed;
    if ('error' in current) {
      failure = current.error;
      return;
    }
    const result = await request.run(
      () => updateSlaPolicy({ projectId, policy: current.policy }),
      (refused) => {
        forbidden = refused.error === 'Forbidden';
        failure = actionErrorText(refused.error, m.projects_sla_admins_only());
      },
    );
    if (!result) return;
    saved = result.policy;
    toast.success(m.projects_sla_saved());
  }

  async function apply() {
    const result = await request.run(
      () => applySlaPolicyToOpenIssues({ projectId }),
      (refused) => toast.error(actionErrorText(refused.error, m.projects_sla_admins_only())),
      m.common_error_generic(),
    );
    if (result) toast.success(m.projects_sla_updated({ count: result.updated }));
  }
</script>

<div class="flex flex-col gap-6">
  {#if !canEdit}
    <p class="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
      {m.projects_sla_owners_admins_only()} <Access />
    </p>
  {/if}

  <form onsubmit={save} class="flex flex-col gap-5">
    <fieldset {disabled} class="flex flex-col gap-1">
      <legend class="mb-2 text-sm font-medium">{m.projects_sla_targets_by_priority()}</legend>
      <ul class="flex flex-col divide-y divide-border rounded-lg border border-border">
        {#each SLA_PRIORITIES as priority (priority)}
          {@const id = `sla-${priority}`}
          <li class="flex items-center gap-3 px-3 py-2">
            <PriorityIcon {priority} size={14} />
            <label for={id} class="flex-1 text-sm">
              {PRIORITY_LABEL[priority]}
            </label>
            <Input
              {id}
              type="number"
              inputmode="numeric"
              min={1}
              step={1}
              placeholder={m.projects_sla_no_sla()}
              value={rows[priority].amount}
              oninput={(e) => set(priority, { amount: e.currentTarget.value })}
              class="h-8 w-24 tabular-nums"
            />
            <Select
              value={rows[priority].unit}
              onValueChange={(unit: string) => set(priority, { unit: unit as Unit })}
              {disabled}
              items={UNIT_ITEMS}
            >
              <SelectTrigger class="w-24" aria-label={m.projects_sla_unit_aria({ priority: PRIORITY_LABEL[priority] })}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="hours">{m.projects_sla_unit_hours()}</SelectItem>
                <SelectItem value="days">{m.projects_sla_unit_days()}</SelectItem>
              </SelectContent>
            </Select>
          </li>
        {/each}
      </ul>
      <p class="mt-1 text-xs text-muted-foreground">
        {m.projects_sla_explain()}
      </p>
    </fieldset>
    {#if canEdit}
      <div>
        {#if failure}
        <p class="mb-2 text-sm text-destructive" role="alert">{failure} {#if forbidden}<Access />{/if}</p>
      {:else if !dirty}
        <p class="mb-2 text-xs text-muted-foreground">{m.common_unsaved()}</p>
      {/if}
      <Button type="submit" pending={request.pending} disabled={!dirty}>
          {m.common_save_changes()}
        </Button>
      </div>
    {/if}
  </form>

  {#if canEdit}
    <Separator />
    <section class="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap">
      <div class="flex flex-col gap-0.5">
        <h2 class="text-sm font-medium">{m.projects_sla_apply_heading()}</h2>
        <p class="text-xs text-muted-foreground">
          {m.projects_sla_apply_desc()}
          {#if dirty}<strong class="block">{m.projects_sla_save_first()}</strong>{/if}
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={request.pending || dirty}
        title={dirty ? m.projects_sla_save_first() : undefined}
        onclick={() => (confirming = true)}
      >
        {m.projects_sla_apply_button()}
      </Button>
    </section>
  {/if}

  <ConfirmDialog
    bind:open={confirming}
    title={m.projects_sla_apply_title()}
    description={hasTargets ? m.projects_sla_apply_confirm_targets() : m.projects_sla_apply_confirm_none()}
    confirm={m.projects_sla_apply()}
    onConfirm={apply}
    variant="default"
  />
</div>
