<script lang="ts">
  import ListPicker, { type ListPickerProps } from './list-picker.svelte';
  import StateOptions, { type StateOptionsProps } from './state-options.svelte';

  let { open = $bindable(), ...props }: ListPickerProps<StateOptionsProps> = $props();
</script>

<ListPicker {...props} bind:open of={StateOptions} />
