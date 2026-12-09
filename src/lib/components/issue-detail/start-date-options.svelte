<!-- Quick options + calendar for StartDatePicker. -->
<script module lang="ts">
  import { m } from '@/lib/i18n';
  import { addDays, toDateString } from '@/lib/dates';

  function quickOptions(today = new Date()) {
    // Next Monday (a week from today when today is Monday).
    const monday = addDays(today, ((8 - today.getDay()) % 7) || 7);
    return [
      { label: m.common_today(), date: today },
      { label: m.common_tomorrow(), date: addDays(today, 1) },
      { label: m.shared_date_next_week(), date: monday },
      { label: m.shared_date_in_two_weeks(), date: addDays(monday, 7) },
    ].map((option) => ({ ...option, value: toDateString(option.date) }));
  }
</script>

<script lang="ts">
  import CalendarDaysIcon from '@lucide/svelte/icons/calendar-days';
  import XIcon from '@lucide/svelte/icons/x';

  import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/lib/components/ui/command';
  import { formatDueDate, fromDateString } from '@/lib/dates';

  let {
    value,
    onSelect,
  }: {
    value: string | null | undefined;
    onSelect: (startDate: string | null) => void;
  } = $props();

  const selected = $derived(value ? fromDateString(value) : undefined);
  const options = quickOptions();
</script>

<div class="flex flex-col">
  <Command>
    <CommandInput placeholder={m.issues_startdate_placeholder()} />
    <CommandList>
      <CommandGroup>
        {#each options as option (option.label)}
          <CommandItem value={option.label} data-checked={option.value === value} onSelect={() => onSelect(option.value)}>
            <CalendarDaysIcon class="text-muted-foreground" />
            {option.label}
            <span class="ml-auto text-xs text-muted-foreground">{formatDueDate(option.value)}</span>
          </CommandItem>
        {/each}
        {#if value}
          <CommandItem value={m.issues_startdate_remove()} onSelect={() => onSelect(null)}>
            <XIcon class="text-muted-foreground" />
            {m.issues_startdate_remove()}
          </CommandItem>
        {/if}
      </CommandGroup>
    </CommandList>
    <CommandSeparator />
  </Command>
  {#await import('@/lib/components/ui/calendar') then { Calendar }}
    <Calendar
      mode="single"
      {selected}
      defaultMonth={selected}
      onSelect={(date) => date && onSelect(toDateString(date))}
      class="mx-auto"
    />
  {/await}
</div>
