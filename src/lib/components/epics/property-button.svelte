<!--
  Trigger that shows a property: its icon (or a person) and value, or `empty` when it has none.
  A ghost button in the sidebars, an outline `chip` in the create dialogs. Spread a picker
  trigger's `props` onto it; `children` replace the content.
-->
<script lang="ts">
  import type { Component } from 'svelte';

  import { Avatar } from '@/lib/components/ui-icons';
  import { Button, type ButtonProps } from '@/lib/components/ui/button';

  let {
    chip = false,
    icon: Icon,
    person,
    value,
    empty,
    children,
    ref = $bindable(null),
    ...props
  }: ButtonProps & {
    chip?: boolean;
    icon?: Component<{ class?: string }>;
    person?: { name: string; image: string | null } | null;
    value?: string | null;
    empty?: string;
  } = $props();

  const text = $derived(person?.name ?? value);
</script>

<Button
  bind:ref
  type="button"
  variant={chip ? 'outline' : 'ghost'}
  size={chip ? 'xs' : 'sm'}
  class={chip
    ? 'max-w-48 font-normal text-muted-foreground aria-expanded:text-foreground'
    : '-ml-2 max-w-full gap-2 font-normal'}
  {...props}
>
  {#if children}
    {@render children()}
  {:else}
    {#if person}
      <Avatar name={person.name} src={person.image} size={20} class={chip ? '-my-1 size-4' : undefined} />
    {:else if Icon}
      <Icon class={chip ? undefined : 'text-muted-foreground'} />
    {/if}
    <span class={text ? ['truncate', chip && 'text-foreground'] : 'text-muted-foreground'}>{text || empty}</span>
  {/if}
</Button>
