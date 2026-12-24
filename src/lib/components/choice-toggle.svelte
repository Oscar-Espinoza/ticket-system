<!-- A row of buttons where exactly one is on: filters, tabs-like switches, units. -->
<script lang="ts" generics="T extends string, O extends { value: T; label: string; count?: number }">
  import type { Snippet } from 'svelte';

  import { ToggleGroup, ToggleGroupItem } from '@/lib/components/ui/toggle-group';

  let {
    label,
    options,
    value,
    onChange,
    outline = true,
    class: className,
    option: custom,
  }: {
    /** For screen readers. */
    label: string;
    options: readonly O[];
    value: T;
    onChange: (value: T) => void;
    outline?: boolean;
    class?: string;
    /** Draws an option; by default its label and count. */
    option?: Snippet<[O]>;
  } = $props();
</script>

<!-- Pressing the active button again would turn it off: ignored. -->
<ToggleGroup
  type="single"
  size="sm"
  variant={outline ? 'outline' : 'default'}
  spacing={0}
  bind:value={() => value, (next: string) => next && onChange(next as T)}
  aria-label={label}
  class={className}
>
  {#each options as option (option.value)}
    <ToggleGroupItem value={option.value} class={outline ? 'gap-1.5 px-2.5 text-xs' : 'h-6 px-2 text-xs'}>
      {#if custom}
        {@render custom(option)}
      {:else}
        {option.label}
        {#if option.count !== undefined}
          <span class="text-muted-foreground tabular-nums">{option.count}</span>
        {/if}
      {/if}
    </ToggleGroupItem>
  {/each}
</ToggleGroup>
