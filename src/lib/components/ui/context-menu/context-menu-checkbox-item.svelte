<script lang="ts">
  import type { Snippet } from "svelte"
  import { ContextMenu as MenuPrimitive, type WithoutChildrenOrChild } from "bits-ui"
  import CheckIcon from "@lucide/svelte/icons/check"
  import { cn } from "@/lib/utils"

  let {
    ref = $bindable(null),
    checked = $bindable(false),
    class: className,
    inset,
    children: childrenProp,
    ...restProps
  }: WithoutChildrenOrChild<MenuPrimitive.CheckboxItemProps> & { inset?: boolean; children?: Snippet } = $props()
</script>

<MenuPrimitive.CheckboxItem
  bind:ref
  data-slot="context-menu-checkbox-item"
  data-inset={inset}
  class={cn(
    "relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    className
  )}
  bind:checked
  {...restProps}
>
  {#snippet children({ checked: isChecked })}
    <span class="pointer-events-none absolute right-2">
      {#if isChecked}<CheckIcon />{/if}
    </span>
    {@render childrenProp?.()}
  {/snippet}
</MenuPrimitive.CheckboxItem>
