<script lang="ts">
  import ListPicker, { type ListPickerProps } from './list-picker.svelte';
  import PriorityOptions, { type PriorityOptionsProps } from './priority-options.svelte';

  let { open = $bindable(), ...props }: ListPickerProps<PriorityOptionsProps> = $props();
</script>

<ListPicker {...props} bind:open of={PriorityOptions} class="w-48" />
