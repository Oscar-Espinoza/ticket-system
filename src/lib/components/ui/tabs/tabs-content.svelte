<script lang="ts">
  import { Tabs as TabsPrimitive, type WithoutChild } from 'bits-ui';
  import { cn } from '@/lib/utils';

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithoutChild<TabsPrimitive.ContentProps> = $props();
</script>

<!-- bits keeps what is inside a hidden tab mounted; here it is not. -->
<TabsPrimitive.Content
  bind:ref
  data-slot="tabs-content"
  class={cn('flex-1 text-sm outline-none', className)}
  {...restProps}
>
  {#snippet child({ props })}
    <div {...props}>
      {#if !props.hidden}
        {@render children?.()}
      {/if}
    </div>
  {/snippet}
</TabsPrimitive.Content>
