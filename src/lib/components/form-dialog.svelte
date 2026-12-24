<!--
  A dialog around one form: title, fields, the reason it was refused, Cancel and Submit.
  Open while `open` (default: while mounted); every way out calls `onClose`. Ctrl/⌘+Enter submits.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  import { actionErrorText } from '@/lib/action-errors';
  import { m } from '@/lib/i18n';
  import AccessLink from '@/lib/components/settings/access-link.svelte';
  import { Button } from '@/lib/components/ui/button';
  import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
  } from '@/lib/components/ui/dialog';
  import type { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import { cn } from '@/lib/utils';

  let {
    open = true,
    onClose,
    title,
    description,
    hideDescription = false,
    submit,
    onSubmit,
    form,
    pending = form?.pending ?? false,
    disabled = false,
    destructive = false,
    settings = false,
    novalidate = settings,
    inProject = false,
    class: className,
    children,
    extraAction,
  }: {
    open?: boolean;
    onClose: () => void;
    title: string;
    description?: string | Snippet;
    /** Only read out by screen readers. */
    hideDescription?: boolean;
    /** Label of the submit button. */
    submit: string;
    onSubmit: () => unknown;
    /** Runs the action: says when it is busy, and why it was refused when no field does. */
    form?: FormRunner;
    pending?: boolean;
    disabled?: boolean;
    destructive?: boolean;
    /** The look of the settings pages: more space, a quieter Cancel, and `novalidate`. */
    settings?: boolean;
    /** Only our own checks, not the browser's. */
    novalidate?: boolean;
    /** Inside a project: whoever may not do this gets the way to an admin. */
    inProject?: boolean;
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
      {novalidate}
      class={cn('flex flex-col', settings ? 'gap-5' : 'gap-4')}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {#if description}
          <DialogDescription class={hideDescription ? 'sr-only' : undefined}>
            {#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
          </DialogDescription>
        {/if}
      </DialogHeader>
      {@render children?.()}
      {#if form?.error}
        <p role="alert" class="text-sm text-destructive">
          {actionErrorText(form.error)}
          {#if inProject && form.error === 'Forbidden'}<AccessLink />{/if}
        </p>
      {/if}
      <DialogFooter>
        <Button type="button" variant={settings ? 'ghost' : 'outline'} onclick={onClose}>{m.common_cancel()}</Button>
        {@render extraAction?.()}
        <Button type="submit" variant={destructive ? 'destructive' : 'default'} {pending} {disabled}>{submit}</Button>
      </DialogFooter>
    </form>
  </DialogContent>
</Dialog>
