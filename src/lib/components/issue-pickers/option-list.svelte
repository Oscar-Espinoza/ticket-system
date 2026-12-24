<!-- A searchable list of options. With `digitsFrom`, a number key picks one while nothing is typed. -->
<script module lang="ts">
  export interface Option<T> {
    /** null is "none". */
    value: T;
    label: string;
    /** Words the search finds it by; the label when omitted. */
    keywords?: string[];
  }

  export interface OptionListProps<T> {
    options: Option<T>[];
    /** Matches no option when mixed (bulk edit). */
    value: T | null | undefined;
    onSelect: (value: T) => void;
    placeholder: string;
    empty: string;
    icon: Snippet<[value: T]>;
    /** After the label. */
    end?: Snippet<[value: T]>;
    /** The number of the first option. */
    digitsFrom?: 0 | 1;
    /** Space around the items. */
    padded?: boolean;
  }
</script>

<script lang="ts" generics="T extends string | number | null">
  import type { Snippet } from 'svelte';
  import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '@/lib/components/ui/command';
  import { digitShortcut, keywordFilter } from './picker-utils';

  let { options, value, onSelect, placeholder, empty, icon, end, digitsFrom, padded }: OptionListProps<T> = $props();

  let search = $state('');

  function pickDigit(digit: number) {
    const option = digitsFrom === undefined ? undefined : options[digit - digitsFrom];
    if (!option || option.value === null) return false;
    onSelect(option.value);
    return true;
  }
</script>

{#snippet items()}
  {#each options as option, index (option.value)}
    <CommandItem
      value={String(option.value)}
      keywords={option.keywords ?? [option.label]}
      data-checked={option.value === value}
      onSelect={() => onSelect(option.value)}
    >
      {@render icon(option.value)}
      <span class="truncate">{option.label}</span>
      {@render end?.(option.value)}
      {#if digitsFrom !== undefined && option.value !== null && index + digitsFrom <= 9}
        <CommandShortcut>{index + digitsFrom}</CommandShortcut>
      {/if}
    </CommandItem>
  {/each}
{/snippet}

<Command filter={keywordFilter} onkeydown={digitShortcut(search, pickDigit)}>
  <CommandInput bind:value={search} {placeholder} />
  <CommandList>
    <CommandEmpty>{empty}</CommandEmpty>
    {#if padded}<CommandGroup>{@render items()}</CommandGroup>{:else}{@render items()}{/if}
  </CommandList>
</Command>
