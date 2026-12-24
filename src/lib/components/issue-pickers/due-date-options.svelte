<script module lang="ts">
  import type { DateOptionsProps } from './date-options.svelte';

  /** The labels change for other dates (follow-up). */
  export type DueDateOptionsProps = Pick<DateOptionsProps, 'value' | 'onSelect'> &
    Partial<Pick<DateOptionsProps, 'placeholder' | 'removeLabel'>>;
</script>

<script lang="ts">
  import { m } from '@/lib/i18n';
  import DateOptions from './date-options.svelte';
  import { dueDateQuickOptions } from './option-builders';

  let { value, onSelect, placeholder = m.shared_set_due_date(), removeLabel = m.shared_remove_due_date() }: DueDateOptionsProps =
    $props();
</script>

<DateOptions {value} {onSelect} {placeholder} {removeLabel} quick={dueDateQuickOptions()} />
