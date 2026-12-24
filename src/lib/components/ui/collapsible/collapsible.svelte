<script lang="ts">
  import { Collapsible as CollapsiblePrimitive } from "bits-ui"

  let {
    ref = $bindable(null),
    open = $bindable(),
    defaultOpen = false,
    ...restProps
  }: CollapsiblePrimitive.RootProps & {
    /** Whether it starts open, when `open` is not passed. */
    defaultOpen?: boolean
  } = $props()

  // svelte-ignore state_referenced_locally
  if (open === undefined) open = defaultOpen
</script>

<CollapsiblePrimitive.Root
  bind:ref
  bind:open={() => open ?? false, (v) => (open = v)}
  data-slot="collapsible"
  {...restProps}
/>
