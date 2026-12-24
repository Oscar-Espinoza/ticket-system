<!-- Renders nothing (not even the trigger) when estimates are off. -->
<script lang="ts">
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import EstimateOptions, { type EstimateOptionsProps } from './estimate-options.svelte';
  import ListPicker, { type ListPickerProps } from './list-picker.svelte';

  let { open = $bindable(), ...props }: ListPickerProps<EstimateOptionsProps> = $props();

  const data = useProjectData();
</script>

{#if data.project.estimateScale !== 'none'}
  <ListPicker {...props} bind:open of={EstimateOptions} class="w-48" />
{/if}
