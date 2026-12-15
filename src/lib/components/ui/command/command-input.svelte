<script lang="ts">
  import { Command as CommandPrimitive } from "bits-ui"
  import { m } from "@/lib/i18n"
  import X from "@lucide/svelte/icons/x"
  import SearchIcon from "@lucide/svelte/icons/search"
  import { cn } from "@/lib/utils"
  import { focusOnMount } from "@/lib/svelte/focus"
  import { InputGroup, InputGroupAddon } from "@/lib/components/ui/input-group"

  let {
    ref = $bindable(null),
    value = $bindable(""),
    onValueChange,
    class: className,
    autofocus,
    ...restProps
  }: CommandPrimitive.InputProps & {
    /** cmdk contract: called with the new search text on every change. */
    onValueChange?: (search: string) => void
  } = $props()

  function setValue(next: string) {
    value = next
    onValueChange?.(next)
  }
</script>

<div data-slot="command-input-wrapper" class="p-1 pb-0">
  <InputGroup class="h-8! rounded-lg! border-input/30 bg-input/30 shadow-none! *:data-[slot=input-group-addon]:pl-2!">
    <CommandPrimitive.Input
      bind:ref
      bind:value={() => value ?? "", setValue}
      data-slot="command-input"
      class={cn(
        "w-full text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {autofocus}
      {@attach autofocus ? focusOnMount : undefined}
      {...restProps}
    />
    <InputGroupAddon>
      <SearchIcon class="size-4 shrink-0 opacity-50" />
    </InputGroupAddon>
    {#if value}
      <InputGroupAddon align="inline-end">
        <button
          type="button"
          class="grid size-7 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={m.common_reset_search()}
          title={m.common_reset_search()}
          onclick={() => {
            setValue("")
            ref?.focus()
          }}
        >
          <X class="size-4" />
        </button>
      </InputGroupAddon>
    {/if}
  </InputGroup>
</div>
