<script lang="ts">
  import { Dialog as SheetPrimitive, type WithoutChild } from 'bits-ui';
  import { cn } from '@/lib/utils';

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithoutChild<SheetPrimitive.TitleProps> = $props();
</script>

<!-- An <h2>: bits-ui would render a div with role="heading". -->
<SheetPrimitive.Title
  bind:ref
  data-slot="sheet-title"
  class={cn('font-heading text-base font-medium text-foreground', className)}
  {...restProps}
>
  {#snippet child({ props })}
    <h2 {...props}>{@render children?.()}</h2>
  {/snippet}
</SheetPrimitive.Title>
