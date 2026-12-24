<!--
  A dialog around one form: title, fields, the reason it was refused, Cancel and Submit.
  Open while `open` (default: while mounted); every way out calls `onClose`. Ctrl/⌘+Enter submits.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  import { m } from '@/lib/i18n';
  import { Button } from '@/lib/components/ui/button';
  import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
  } from '@/lib/components/ui/dialog';
  import { cn } from '@/lib/utils';

  let {
    open = true,
    onClose,
    title,
    description,
    hideDescription = false,
    submit,
    onSubmit,
    pending = false,
    disabled = false,
    destructive = false,
    error,
    settings = false,
    class: className,
    children,
    extraAction,
  }: {
    open?: boolean;
    onClose: () => void;
    title: string;
    description: string;
    /** Only read out by screen readers. */
    hideDescription?: boolean;
    /** Label of the submit button. */
    submit: string;
    onSubmit: () => unknown;
    pending?: boolean;
    disabled?: boolean;
    destructive?: boolean;
    /** A refusal that belongs to no single field. */
    error?: string | null;
    /** The look of the settings pages: more space, a quieter Cancel, and our own checks instead of the browser's. */
    settings?: boolean;
    class?: string;
    children?: Snippet;
    /** One more button, between Cancel and Submit. */
    extraAction?: Snippet;
  } = $props();

  function handleKeydown(event: KeyboardEvent & { currentTarget: HTMLFormElement }) {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (!pending && !disabled) event.currentTarget.requestSubmit();
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    void onSubmit();
  }
</script>

<Dialog bind:open={() => open, (next) => !next && onClose()}>
  <DialogContent class={cn(!settings && 'sm:max-w-md', className)}>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <form
      onsubmit={handleSubmit}
      onkeydown={handleKeydown}
      novalidate={settings}
      class={cn('flex flex-col', settings ? 'gap-5' : 'gap-4')}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription class={hideDescription ? 'sr-only' : undefined}>{description}</DialogDescription>
      </DialogHeader>
      {@render children?.()}
      {#if error}<p id="form-dialog-error" role="alert" class="text-sm text-destructive">{error}</p>{/if}
      <DialogFooter>
        <Button type="button" variant={settings ? 'ghost' : 'outline'} onclick={onClose}>{m.common_cancel()}</Button>
        {@render extraAction?.()}
        <Button type="submit" variant={destructive ? 'destructive' : 'default'} {pending} {disabled}>{submit}</Button>
      </DialogFooter>
    </form>
  </DialogContent>
</Dialog>
