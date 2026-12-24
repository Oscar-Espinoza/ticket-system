<!-- Renders nothing when the project's estimate scale is "none". -->
<script module lang="ts">
  export interface EstimateOptionsProps {
    /** null = no estimate; undefined = mixed (bulk edit). */
    value: number | null | undefined;
    onSelect: (estimate: number | null) => void;
  }
</script>

<script lang="ts">
  import TriangleIcon from '@lucide/svelte/icons/triangle';

  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import { estimateOptions } from '@/lib/estimates';
  import { m } from '@/lib/i18n';
  import OptionList, { type Option } from './option-list.svelte';

  let props: EstimateOptionsProps = $props();

  const data = useProjectData();
  const estimates = $derived(estimateOptions(data.project.estimateScale));
  const options = $derived<Option<number | null>[]>([
    { value: null, label: m.issues_estimate_none(), keywords: [m.issues_estimate_none(), m.common_none()] },
    ...estimates.map(({ value, label }) => ({
      value,
      label: label !== String(value) ? label : m.shared_estimate_point_suffix({ count: value, label }),
      keywords: [label, m.issues_estimate_points({ label })],
    })),
  ]);
</script>

{#if estimates.length > 0}
  <OptionList
    {...props}
    {options}
    placeholder={m.issues_estimate_set_placeholder()}
    empty={m.issues_estimate_none_found()}
  >
    {#snippet icon(estimate)}<TriangleIcon class={estimate === null ? 'text-muted-foreground' : ''} />{/snippet}
  </OptionList>
{/if}
