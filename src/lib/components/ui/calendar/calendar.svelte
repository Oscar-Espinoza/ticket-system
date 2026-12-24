<!-- One-date calendar. Keyboard, grid roles, labels and week start come from bits-ui; dates in and out are local `Date`s. -->
<script lang="ts">
  import { CalendarDate, type DateValue } from '@internationalized/date';
  import { Calendar } from 'bits-ui';
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';

  import { buttonVariants } from '@/lib/components/ui/button';
  import { currentLocale, m } from '@/lib/i18n';
  import { cn } from '@/lib/utils';

  let {
    selected,
    onSelect,
    before,
    autoFocus = false,
    class: className,
  }: {
    selected?: Date;
    onSelect: (date: Date) => void;
    /** Days before this one can't be picked. */
    before?: Date;
    /** Focus the selected day, or today, when the calendar opens. */
    autoFocus?: boolean;
    class?: string;
  } = $props();

  const toValue = (date: Date) => new CalendarDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const toDate = (value: DateValue) => new Date(value.year, value.month - 1, value.day);

  const today = toValue(new Date());
  const value = $derived(selected && toValue(selected));
  const first = $derived(before && toValue(before));
  // svelte-ignore state_referenced_locally
  let shown = $state<DateValue>(value ?? today);
  let ref = $state<HTMLElement | null>(null);

  const caption = (month: DateValue) =>
    toDate(month).toLocaleDateString(currentLocale(), { month: 'long', year: 'numeric' });
  const navButton = cn(buttonVariants({ variant: 'ghost' }), 'size-7 p-0 select-none aria-disabled:opacity-50');

  // bits-ui's own initial focus lands on the cell, which can't take it.
  $effect(() => {
    if (autoFocus) ref?.querySelector<HTMLElement>("[data-bits-day][tabindex='0']")?.focus();
  });
</script>

<Calendar.Root
  bind:ref
  type="single"
  bind:value={() => value, (next) => next && onSelect(toDate(next))}
  bind:placeholder={shown}
  locale={currentLocale()}
  weekdayFormat="short"
  disableDaysOutsideMonth={false}
  isDateDisabled={(date) => first !== undefined && date.compare(first) < 0}
  data-slot="calendar"
  class={cn('relative w-fit p-2', className)}
>
  {#snippet children({ months, weekdays })}
    <!-- The arrows are child snippets because bits-ui puts its own English aria-label over ours. -->
    <nav class="absolute inset-x-2 top-2 flex items-center justify-between" aria-label={m.editor_cal_nav()}>
      <Calendar.PrevButton class={navButton}>
        {#snippet child({ props })}
          <button {...props} aria-label={m.editor_cal_prev()}><ChevronLeftIcon class="size-4" /></button>
        {/snippet}
      </Calendar.PrevButton>
      <Calendar.NextButton class={navButton}>
        {#snippet child({ props })}
          <button {...props} aria-label={m.editor_cal_next()}><ChevronRightIcon class="size-4" /></button>
        {/snippet}
      </Calendar.NextButton>
    </nav>
    {#each months as month (month.value.toString())}
      <div class="flex h-7 items-center justify-center px-7 text-sm font-medium select-none">
        <span role="status" aria-live="polite">{caption(month.value)}</span>
      </div>
      <Calendar.Grid class="mt-4 w-full border-collapse" aria-label={caption(month.value)}>
        <Calendar.GridHead>
          <Calendar.GridRow class="flex">
            {#each weekdays as weekday, i (i)}
              <Calendar.HeadCell
                class="flex-1 text-[0.8rem] font-normal text-muted-foreground select-none"
                scope="col"
              >
                {weekday.slice(0, 2)}
              </Calendar.HeadCell>
            {/each}
          </Calendar.GridRow>
        </Calendar.GridHead>
        <Calendar.GridBody>
          {#each month.weeks as week, w (w)}
            <Calendar.GridRow class="mt-2 flex w-full">
              {#each week as date (date.toString())}
                <Calendar.Cell
                  {date}
                  month={month.value}
                  class={cn(
                    'aspect-square h-full w-full rounded-md p-0 text-center select-none',
                    'data-outside-month:text-muted-foreground data-disabled:text-muted-foreground data-disabled:opacity-50',
                    date.compare(today) === 0 && 'bg-muted text-foreground data-selected:rounded-none',
                  )}
                >
                  <Calendar.Day>
                    {#snippet child({ props })}
                      <button
                        {...props}
                        type="button"
                        disabled={first && date.compare(first) < 0}
                        class={cn(
                          buttonVariants({ variant: 'ghost', size: 'icon' }),
                          'relative aspect-square size-auto w-full min-w-7 border-0 leading-none font-normal',
                          'focus:z-10 focus:border-ring focus:ring-[3px] focus:ring-ring/50',
                          'data-selected:bg-primary data-selected:text-primary-foreground dark:hover:text-foreground',
                        )}
                      >
                        {date.day}
                      </button>
                    {/snippet}
                  </Calendar.Day>
                </Calendar.Cell>
              {/each}
            </Calendar.GridRow>
          {/each}
        </Calendar.GridBody>
      </Calendar.Grid>
    {/each}
  {/snippet}
</Calendar.Root>
