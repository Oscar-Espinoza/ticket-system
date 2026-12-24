<!--
  A drop-down where one option is chosen:

    <SelectMenu bind:value options={[{ value: null, label: 'Nobody' }, …]} aria-label="…" />

  Values may be strings, numbers or null. `option` draws an option, in the list and in the button.
-->
<script lang="ts" generics="T extends string | number | null, O extends SelectMenuOption<T>">
  import type { Snippet } from 'svelte';

  import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
  } from '@/lib/components/ui/select';
  import type { SelectMenuOption } from './select-menu-option';

  let {
    options,
    value = $bindable(),
    onChange = (next) => (value = next),
    option: custom,
    placeholder = '',
    disabled = false,
    name,
    id,
    size,
    align,
    class: className,
    'aria-label': ariaLabel,
  }: {
    options: readonly O[];
    value: T;
    /** Instead of `bind:value`: the shown value stays `value` until the parent changes it. */
    onChange?: (value: T) => void;
    option?: Snippet<[O]>;
    /** Shown while `value` is not one of the options. */
    placeholder?: string;
    disabled?: boolean;
    /** Field name, inside a form that is sent as FormData. */
    name?: string;
    id?: string;
    size?: 'sm' | 'default';
    align?: 'start' | 'center' | 'end';
    class?: string;
    'aria-label'?: string;
  } = $props();

  // The drop-down underneath wants strings, and reads '' as "nothing chosen".
  const keyOf = (v: T) => String(v) || '__empty';
  const items = $derived(options.map((o) => ({ value: keyOf(o.value), label: o.label, disabled: o.disabled })));
  const current = $derived(options.find((o) => o.value === value));
  const groups = $derived([...new Set(options.map((o) => o.group))]);

  function pick(key: string) {
    const picked = options.find((o) => keyOf(o.value) === key);
    if (picked) onChange(picked.value);
  }
</script>

{#snippet draw(option: O)}
  {#if custom}{@render custom(option)}{:else}{option.label}{/if}
{/snippet}

{#snippet list(group: string | undefined)}
  {#each options.filter((o) => o.group === group) as option (option.value)}
    {#if option.separated}<SelectSeparator />{/if}
    <SelectItem value={keyOf(option.value)} label={option.label} disabled={option.disabled} title={option.title}>
      {@render draw(option)}
    </SelectItem>
  {/each}
{/snippet}

<Select {items} {name} {disabled} bind:value={() => (current ? keyOf(current.value) : ''), pick}>
  <SelectTrigger {id} {size} class={className} aria-label={ariaLabel}>
    <SelectValue {placeholder}>
      {#if current}{@render draw(current)}{:else}{placeholder}{/if}
    </SelectValue>
  </SelectTrigger>
  <SelectContent {align}>
    {#each groups as group (group)}
      {#if group === undefined}
        {@render list(group)}
      {:else}
        <SelectGroup>
          <SelectLabel>{group}</SelectLabel>
          {@render list(group)}
        </SelectGroup>
      {/if}
    {/each}
  </SelectContent>
</Select>
