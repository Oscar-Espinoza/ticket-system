<script lang="ts">
  import { m } from '@/lib/i18n';
  import ChoiceToggle from '@/lib/components/choice-toggle.svelte';
  import type { ChartUnit } from '@/lib/cycle-utils';

  let { value, onChange }: { value: ChartUnit; onChange: (unit: ChartUnit) => void } = $props();
</script>

<ChoiceToggle
  label={m.projects_cycle_chart_unit()}
  options={[
    { value: 'issues', label: m.projects_chart_unit_issues() },
    { value: 'points', label: m.projects_chart_unit_points() },
  ]}
  {value}
  {onChange}
  outline={false}
/>
