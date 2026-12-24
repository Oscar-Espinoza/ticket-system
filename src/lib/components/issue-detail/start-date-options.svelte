<script lang="ts">
  import DateOptions, { type DateOptionsProps } from '@/lib/components/issue-pickers/date-options.svelte';
  import { startDateQuickOptions } from '@/lib/components/issue-pickers/option-builders';
  import { m } from '@/lib/i18n';

  let props: Pick<DateOptionsProps, 'value' | 'onSelect'> = $props();
</script>

<DateOptions
  {...props}
  quick={startDateQuickOptions()}
  placeholder={m.issues_startdate_placeholder()}
  removeLabel={m.issues_startdate_remove()}
/>
