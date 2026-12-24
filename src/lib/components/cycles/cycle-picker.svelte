<script lang="ts">
  import ListPicker, { type ListPickerProps } from '@/lib/components/issue-pickers/list-picker.svelte';
  import CycleOptions, { type CycleOptionsProps } from './cycle-options.svelte';

  let { open = $bindable(), ...props }: ListPickerProps<CycleOptionsProps> = $props();
</script>

<ListPicker {...props} bind:open of={CycleOptions} class="w-72" />
