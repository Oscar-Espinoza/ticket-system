<script lang="ts">
  import ListPicker, { type ListPickerProps } from './list-picker.svelte';
  import DueDateOptions, { type DueDateOptionsProps } from './due-date-options.svelte';

  let { open = $bindable(), ...props }: ListPickerProps<DueDateOptionsProps> = $props();
</script>

<ListPicker {...props} bind:open of={DueDateOptions} class="w-auto min-w-64" />
