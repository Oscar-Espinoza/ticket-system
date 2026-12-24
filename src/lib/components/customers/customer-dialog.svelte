<!-- Create a customer, or edit `customer`. Mounted only while open. -->
<script lang="ts">
  import { goto } from '$app/navigation';
  import UserRoundIcon from '@lucide/svelte/icons/user-round';
  import { toast } from 'svelte-sonner';

  import { m } from '@/lib/i18n';
  import { createCustomer, updateCustomer, type CustomerActionResult } from '@/lib/actions/customers';
  import MemberPicker from '@/lib/components/epics/member-picker.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { Label } from '@/lib/components/ui/label';
  import { Avatar } from '@/lib/components/ui-icons';
  import {
    CUSTOMER_NAME_MAX,
    CUSTOMER_STATUSES,
    CUSTOMER_STATUS_LABEL,
    CUSTOMER_TIER_MAX,
    customerPath,
    splitDomains,
    type CustomerRow,
    type CustomerStatus,
  } from '@/lib/customer-model';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import { STATUS_DOT_CLASS } from './customer-glyphs';

  let {
    customer,
    tiers,
    openAfterCreate = false,
    onClose,
  }: {
    customer?: CustomerRow;
    /** Tier suggestions (tiers already in use). */
    tiers: string[];
    openAfterCreate?: boolean;
    onClose: () => void;
  } = $props();

  const data = useProjectData();
  const uid = $props.id();

  /** "120k" / "1.5m" / "120,000" → 120000; '' → null; NaN when unparseable. */
  function parseAmount(value: string): number | null {
    const trimmed = value.trim().toLowerCase().replace(/[$,\s_]/g, '');
    if (!trimmed) return null;
    const match = /^(\d+(?:\.\d+)?)([km]?)$/.exec(trimmed);
    if (!match) return Number.NaN;
    const scale = match[2] === 'k' ? 1_000 : match[2] === 'm' ? 1_000_000 : 1;
    return Math.round(Number(match[1]) * scale);
  }

  // Seeded once per mount (the dialog remounts the form on every open), like useState.
  // svelte-ignore state_referenced_locally
  let name = $state(customer?.name ?? '');
  // svelte-ignore state_referenced_locally
  let domains = $state(customer?.domains.join(', ') ?? '');
  // svelte-ignore state_referenced_locally
  let status = $state<CustomerStatus>(customer?.status ?? 'active');
  // svelte-ignore state_referenced_locally
  let tier = $state(customer?.tier ?? '');
  // svelte-ignore state_referenced_locally
  let revenue = $state(customer?.revenue?.toString() ?? '');
  // svelte-ignore state_referenced_locally
  let size = $state(customer?.size?.toString() ?? '');
  // svelte-ignore state_referenced_locally
  let ownerId = $state<string | null>(customer ? (customer.owner?.id ?? null) : data.viewer.id);
  const form = new FormRunner();

  const owner = $derived(data.members.find((m) => m.id === ownerId) ?? customer?.owner ?? null);

  async function submit() {
    const revenueValue = parseAmount(revenue);
    const sizeValue = parseAmount(size);
    if (Number.isNaN(revenueValue)) return form.refuse(m.auth_customers_revenue_format(), 'revenue');
    if (Number.isNaN(sizeValue)) return form.refuse(m.auth_customers_size_format(), 'size');
    const input = {
      name,
      domains: splitDomains(domains),
      status,
      tier: tier.trim() || null,
      revenue: revenueValue,
      size: sizeValue,
      ownerId,
    };
    const projectId = data.project.id;
    const result = await form.submit<CustomerActionResult<{ id?: string }>>(() =>
      customer
        ? updateCustomer({ projectId, id: customer.id, patch: input })
        : createCustomer({ projectId, ...input }),
    );
    if (!result) return;
    toast.success(customer ? m.auth_customers_updated() : m.auth_customers_created({ name: name.trim() }));
    onClose();
    if (openAfterCreate && result.id) void goto(customerPath(projectId, result.id));
  }

  const statusItems = CUSTOMER_STATUSES.map((s) => ({ value: s, label: CUSTOMER_STATUS_LABEL[s] }));
</script>

<FormDialog
  {form}
  {onClose}
  title={customer ? m.auth_customers_edit_title() : m.auth_customers_new()}
  description={m.auth_customers_form_description()}
  submit={customer ? m.common_save() : m.auth_customers_create()}
  onSubmit={submit}
  disabled={!name.trim()}
  class="sm:max-w-lg"
>
  <TextField
    {form}
    field="name"
    label={m.common_name()}
    bind:value={name}
    placeholder={m.auth_customers_name_placeholder()}
    maxlength={CUSTOMER_NAME_MAX}
    autofocus
  />
  <TextField
    {form}
    field="domains"
    label={m.auth_customers_domains()}
    hint={m.auth_customers_domains_hint()}
    bind:value={domains}
    placeholder={m.auth_customers_domains_placeholder()}
  />
  <div class="grid grid-cols-2 gap-3">
    <div class="flex flex-col gap-1.5">
      <Label for="{uid}-status">{m.common_status()}</Label>
      <SelectMenu id="{uid}-status" class="w-full" options={statusItems} bind:value={status}>
        {#snippet option({ value, label })}
          <span class="size-2 rounded-full {STATUS_DOT_CLASS[value]}"></span>
          {label}
        {/snippet}
      </SelectMenu>
    </div>
    <TextField
      {form}
      field="tier"
      label={m.auth_customers_tier()}
      bind:value={tier}
      placeholder={m.auth_customers_tier_placeholder()}
      maxlength={CUSTOMER_TIER_MAX}
      list="{uid}-tiers"
    />
    <datalist id="{uid}-tiers">
      {#each tiers as t (t)}<option value={t}></option>{/each}
    </datalist>
    <TextField
      {form}
      field="revenue"
      label={m.auth_customers_annual_revenue()}
      bind:value={revenue}
      placeholder="120k"
      inputmode="decimal"
    />
    <TextField
      {form}
      field="size"
      label={m.auth_customers_size_employees()}
      bind:value={size}
      placeholder="250"
      inputmode="numeric"
    />
  </div>
  <div class="flex flex-col gap-1.5">
    <span class="text-sm font-medium">{m.auth_customers_owner()}</span>
    <MemberPicker
      value={ownerId}
      members={data.members}
      viewerId={data.viewer.id}
      onChange={(id) => (ownerId = id)}
      placeholder={m.auth_customers_set_owner()}
      noneLabel={m.auth_customers_no_owner()}
    >
      {#snippet children({ props })}
        <Button
          {...props}
          type="button"
          variant="outline"
          size="sm"
          class="w-fit font-normal"
          aria-label={owner ? m.auth_customers_owner_aria({ name: owner.name }) : m.auth_customers_owner_aria_none()}
        >
          {#if owner}
            <Avatar name={owner.name} src={owner.image} size={20} class="-my-1 size-4" />
            {owner.name}
          {:else}
            <UserRoundIcon />
            <span class="text-muted-foreground">{m.auth_customers_no_owner()}</span>
          {/if}
        </Button>
      {/snippet}
    </MemberPicker>
  </div>
</FormDialog>
