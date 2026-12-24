<script lang="ts">
  import { Popover as PopoverPrimitive } from 'bits-ui';
  import { cn } from '@/lib/utils';

  type Props = PopoverPrimitive.ContentProps;

  let {
    ref = $bindable(null),
    class: className,
    align = 'center',
    sideOffset = 4,
    trapFocus = false,
    onInteractOutside,
    onCloseAutoFocus,
    ...restProps
  }: Props = $props();

  // On close, focus goes back to the trigger unless the user clicked or focused something else (a Reply
  // box): bits always refocuses the trigger, and what they typed then went to the page's hotkeys.
  let interactedOutside = false;
  const handleInteractOutside: NonNullable<Props['onInteractOutside']> = (e) => {
    onInteractOutside?.(e);
    if (!e.defaultPrevented) interactedOutside = true;
  };
  const handleCloseAutoFocus: NonNullable<Props['onCloseAutoFocus']> = (e) => {
    onCloseAutoFocus?.(e);
    if (!e.defaultPrevented && interactedOutside) e.preventDefault();
    interactedOutside = false;
  };
</script>

<PopoverPrimitive.Portal>
  <PopoverPrimitive.Content
    bind:ref
    data-slot="popover-content"
    {align}
    {sideOffset}
    {trapFocus}
    onInteractOutside={handleInteractOutside}
    onCloseAutoFocus={handleCloseAutoFocus}
    class={cn(
      'z-50 flex w-72 origin-(--bits-popover-content-transform-origin) flex-col gap-2.5 rounded-lg bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
      className,
    )}
    {...restProps}
  />
</PopoverPrimitive.Portal>
