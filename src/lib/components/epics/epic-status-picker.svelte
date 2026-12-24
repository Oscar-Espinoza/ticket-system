<script lang="ts">
  import { OptionPicker, type PickerPopoverProps } from '@/lib/components/issue-pickers';
  import { m } from '@/lib/i18n';
  import { EPIC_STATUSES, EPIC_STATUS_LABEL, type EpicStatus } from '@/lib/epic-model';
  import EpicStatusIcon from './epic-status-icon.svelte';

  let { value, open = $bindable(), ...popover }: PickerPopoverProps & {
    value: EpicStatus;
    onChange: (value: EpicStatus) => void;
  } = $props();

  const options = $derived(EPIC_STATUSES.map((status) => ({ value: status, label: EPIC_STATUS_LABEL[status] })));
</script>

<OptionPicker {...popover} bind:open {value} {options} placeholder={m.projects_change_status()} empty={m.projects_status_not_found()} digitsFrom={1}>
  {#snippet icon(status)}<EpicStatusIcon {status} />{/snippet}
</OptionPicker>
