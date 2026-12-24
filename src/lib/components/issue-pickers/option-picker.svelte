<!-- An OptionList in a popover: picking closes it, then calls `onChange`. -->
<script lang="ts" generics="T extends string | number | null">
  import OptionList, { type OptionListProps } from './option-list.svelte';
  import PickerPopover, { type PickerPopoverProps } from './picker-popover.svelte';

  let {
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
  }: PickerPopoverProps &
    Omit<OptionListProps<T>, 'onSelect'> & { class?: string; onChange: (value: T) => void } = $props();
</script>

<PickerPopover {children} {disabled} bind:open {onOpenChange} {align} {side} {onCloseAutoFocus} class={className}>
  {#snippet content(close)}
    <OptionList
      {...list}
      onSelect={(value) => {
        close();
        onChange(value);
      }}
    />
  {/snippet}
</PickerPopover>
