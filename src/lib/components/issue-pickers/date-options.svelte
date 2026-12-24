<!-- Quick dates, "remove" when one is set, and a calendar. -->
<script module lang="ts">
  export interface DateOptionsProps {
    /** YYYY-MM-DD, or null. */
    value: string | null | undefined;
    onSelect: (date: string | null) => void;
    /** Made when the list opens; it only lives while the popover is open. */
    quick: { label: string; value: string }[];
    placeholder: string;
    removeLabel: string;
  }
</script>

<script lang="ts">
  import CalendarDaysIcon from '@lucide/svelte/icons/calendar-days';
  import XIcon from '@lucide/svelte/icons/x';

  import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/lib/components/ui/command';
  import { formatDueDate, fromDateString, toDateString } from '@/lib/dates';

  let { value, onSelect, quick, placeholder, removeLabel }: DateOptionsProps = $props();

  const selected = $derived(value ? fromDateString(value) : undefined);
</script>

<div class="flex flex-col">
  <Command>
    <CommandInput {placeholder} />
    <CommandList>
      <CommandGroup>
        {#each quick as option (option.label)}
          <CommandItem value={option.label} data-checked={option.value === value} onSelect={() => onSelect(option.value)}>
            <CalendarDaysIcon class="text-muted-foreground" />
            {option.label}
            <span class="ml-auto text-xs text-muted-foreground">{formatDueDate(option.value)}</span>
          </CommandItem>
        {/each}
        {#if value}
          <CommandItem value={removeLabel} onSelect={() => onSelect(null)}>
            <XIcon class="text-muted-foreground" />
            {removeLabel}
          </CommandItem>
        {/if}
      </CommandGroup>
    </CommandList>
    <CommandSeparator />
  </Command>
  {#await import('@/lib/components/ui/calendar') then { Calendar }}
    <Calendar {selected} onSelect={(date) => onSelect(toDateString(date))} class="mx-auto" />
  {/await}
</div>
