<!--
  Any …Options list in a popover: picking closes it, then calls `onChange`.
  The list is `of`; its own props pass through.
-->
<script module lang="ts">
  import type { Component } from 'svelte';
  import type { PickerPopoverProps } from './picker-popover.svelte';

  /** What a picker takes: the props of its list, with `onChange` for `onSelect`, and the popover's. */
  export type ListPickerProps<List extends { onSelect: unknown }> = PickerPopoverProps &
    Omit<List, 'onSelect'> & { onChange: List['onSelect'] };
</script>

<script lang="ts" generics="List extends { onSelect: (...picked: never[]) => void }">
  import PickerPopover from './picker-popover.svelte';

  let {
    of: Options,
    children,
    disabled,
    open = $bindable(),
    onOpenChange,
    align,
    side,
    onCloseAutoFocus,
    class: className,
    onChange,
    ...list
  }: ListPickerProps<List> & { of: Component<List>; class?: string } = $props();
</script>

<PickerPopover {children} {disabled} bind:open {onOpenChange} {align} {side} {onCloseAutoFocus} class={className}>
  {#snippet content(close)}
    <Options
      {...list as unknown as List}
      onSelect={(...picked: never[]) => {
        close();
        onChange(...picked);
      }}
    />
  {/snippet}
</PickerPopover>
