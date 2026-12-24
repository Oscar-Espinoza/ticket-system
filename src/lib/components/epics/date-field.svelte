<!-- A date property: its button and the calendar it opens. -->
<script lang="ts">
  import CalendarDaysIcon from '@lucide/svelte/icons/calendar-days';
  import type { ComponentProps } from 'svelte';

  import { formatDueDate } from '@/lib/dates';
  import DatePicker from './date-picker.svelte';
  import PropertyButton from './property-button.svelte';

  let {
    value,
    empty,
    chip,
    icon = CalendarDaysIcon,
    'aria-label': ariaLabel,
    format = formatDueDate,
    ...picker
  }: Omit<ComponentProps<typeof DatePicker>, 'children'> &
    Pick<ComponentProps<typeof PropertyButton>, 'chip' | 'icon' | 'empty' | 'aria-label'> & {
      format?: (date: string) => string;
    } = $props();
</script>

<DatePicker {...picker} {value}>
  {#snippet children({ props })}
    <PropertyButton {...props} {chip} {icon} value={value && format(value)} {empty} aria-label={ariaLabel} />
  {/snippet}
</DatePicker>
