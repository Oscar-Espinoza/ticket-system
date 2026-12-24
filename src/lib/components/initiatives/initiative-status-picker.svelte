<script lang="ts">
  import { OptionPicker, type PickerPopoverProps } from '@/lib/components/issue-pickers';
  import { m } from '@/lib/i18n';
  import { INITIATIVE_STATUSES, INITIATIVE_STATUS_LABEL, type InitiativeStatus } from '@/lib/initiative-model';
  import InitiativeStatusIcon from './initiative-status-icon.svelte';

  let { value, open = $bindable(), ...popover }: PickerPopoverProps & {
    value: InitiativeStatus;
    onChange: (value: InitiativeStatus) => void;
  } = $props();

  const options = $derived(INITIATIVE_STATUSES.map((status) => ({ value: status, label: INITIATIVE_STATUS_LABEL[status] })));
</script>

<OptionPicker {...popover} bind:open {value} {options} placeholder={m.projects_change_status()} empty={m.projects_status_not_found()} digitsFrom={1}>
  {#snippet icon(status)}<InitiativeStatusIcon {status} />{/snippet}
</OptionPicker>
