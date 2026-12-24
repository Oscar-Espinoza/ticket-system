<!-- Settings → Automations: auto-archive and auto-close periods. -->
<script lang="ts">
  import Access from '@/lib/components/settings/access-link.svelte';
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { updateAutomationSettings } from '@/lib/actions/planning-settings';
  import Field from '@/lib/components/settings/field.svelte';
  import SaveBar from '@/lib/components/settings/save-bar.svelte';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { relativeTime } from '@/lib/relative-time';
  import { AUTOMATION_MONTHS } from '@/lib/cycle-utils';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  interface AutomationSettings {
    autoArchiveMonths: number | null;
    autoCloseMonths: number | null;
  }

  let {
    projectId,
    initial,
    lastRunAt,
    canEdit,
  }: {
    projectId: string;
    initial: AutomationSettings;
    lastRunAt: Date | null;
    canEdit: boolean;
  } = $props();

  // useState(initial): seeded once.
  let values = $state<AutomationSettings>(untrack(() => ({ ...initial })));
  let saved = $state<AutomationSettings>(untrack(() => ({ ...initial })));
  const form = new FormRunner();
  const dirty = $derived(
    values.autoArchiveMonths !== saved.autoArchiveMonths ||
      values.autoCloseMonths !== saved.autoCloseMonths,
  );

  const monthItems = [
    { value: null, label: m.projects_automations_off() },
    ...AUTOMATION_MONTHS.map((months) => ({
      value: months,
      label: m.projects_automations_after_months({ count: months }),
    })),
  ];

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const snapshot = { ...values };
    const done = await form.submit(() => updateAutomationSettings({ projectId, ...snapshot }));
    if (!done) return;
    saved = snapshot;
    toast.success(m.projects_automations_saved());
  }
</script>

{#snippet monthsSelect(id: string, key: keyof AutomationSettings)}
  <SelectMenu
    {id}
    class="w-full max-w-xs"
    options={monthItems}
    bind:value={values[key]}
    disabled={!canEdit || form.pending}
  />
{/snippet}

<form onsubmit={save} class="flex flex-col gap-6">
  {#if !canEdit}
    <p class="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
      {m.projects_settings_owners_admins_only()} <Access />
    </p>
  {/if}
  <Field
    id="auto-archive"
    label={m.projects_auto_archive_label()}
    hint={m.projects_auto_archive_hint()}
  >
    {@render monthsSelect('auto-archive', 'autoArchiveMonths')}
  </Field>
  <Field
    id="auto-close"
    label={m.projects_auto_close_label()}
    hint={m.projects_auto_close_hint()}
  >
    {@render monthsSelect('auto-close', 'autoCloseMonths')}
  </Field>
  <p class="text-xs text-muted-foreground">
    {m.projects_trash_purge()}{#if lastRunAt}<span>{' '}{m.projects_last_run({ time: relativeTime(lastRunAt) })}</span>{/if}
  </p>
  {#if canEdit}<SaveBar {form} changed={dirty} adminsOnly={m.projects_automations_admins_only()} />{/if}
</form>
