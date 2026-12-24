<script lang="ts">
  import type { DateOptionsProps } from '@/lib/components/issue-pickers/date-options.svelte';
  import ListPicker, { type ListPickerProps } from '@/lib/components/issue-pickers/list-picker.svelte';
  import StartDateOptions from './start-date-options.svelte';

  let { open = $bindable(), ...props }: ListPickerProps<Pick<DateOptionsProps, 'value' | 'onSelect'>> = $props();
</script>

<ListPicker {...props} bind:open of={StartDateOptions} class="w-auto min-w-64" />
