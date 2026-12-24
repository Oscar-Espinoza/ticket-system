<script lang="ts">
  import ListPicker, { type ListPickerProps } from './list-picker.svelte';
  import AssigneeOptions, { type AssigneeOptionsProps } from './assignee-options.svelte';

  let { open = $bindable(), ...props }: ListPickerProps<AssigneeOptionsProps> = $props();
</script>

<ListPicker {...props} bind:open of={AssigneeOptions} class="w-60" />
