<script lang="ts">
  import XIcon from '@lucide/svelte/icons/x';

  import { OptionPicker, type Option, type PickerPopoverProps } from '@/lib/components/issue-pickers';
  import { m } from '@/lib/i18n';
  import { HEALTHS, HEALTH_LABEL, type Health } from '@/lib/epic-model';
  import HealthDot from './health-dot.svelte';

  let { value, open = $bindable(), ...popover }: PickerPopoverProps & {
    value: Health | null;
    onChange: (value: Health | null) => void;
  } = $props();

  const options = $derived<Option<Health | null>[]>([
    ...HEALTHS.map((health) => ({ value: health, label: HEALTH_LABEL[health] })),
    ...(value ? [{ value: null, label: m.projects_clear_health(), keywords: ['No health', 'Clear'] }] : []),
  ]);
</script>

<OptionPicker {...popover} bind:open {value} {options} placeholder={m.projects_set_health()} empty={m.projects_epic_no_match()} digitsFrom={1}>
  {#snippet icon(health)}
    {#if health}<HealthDot {health} />{:else}<XIcon class="text-muted-foreground" />{/if}
  {/snippet}
</OptionPicker>
