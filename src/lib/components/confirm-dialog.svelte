<!--
  "Are you sure?" Confirming runs `onConfirm` and closes. With `keepOpen` the caller closes it, for
  instance when the server has agreed. Opens from `open`, or from its own `trigger`.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';

  import { m } from '@/lib/i18n';
  import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
  } from '@/lib/components/ui/alert-dialog';

  let {
    open = $bindable(false),
    title,
    description,
    confirm,
    onConfirm,
    variant = 'destructive',
    size = 'sm',
    pending = false,
    keepOpen = false,
    trigger,
  }: {
    open?: boolean;
    title: string;
    description: string | Snippet;
    /** Label of the button that does it. */
    confirm: string;
    onConfirm: () => unknown;
    variant?: 'destructive' | 'default';
    size?: 'sm' | 'default';
    pending?: boolean;
    keepOpen?: boolean;
    trigger?: Snippet<[{ props: Record<string, unknown> }]>;
  } = $props();

  function handleConfirm(event: MouseEvent) {
    if (keepOpen) event.preventDefault();
    void onConfirm();
  }
</script>

<AlertDialog bind:open>
  {#if trigger}<AlertDialogTrigger child={trigger} />{/if}
  <AlertDialogContent {size}>
    <AlertDialogHeader>
      <AlertDialogTitle>{title}</AlertDialogTitle>
      <AlertDialogDescription>
        {#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
      </AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
      <AlertDialogCancel>{m.common_cancel()}</AlertDialogCancel>
      <AlertDialogAction {variant} disabled={pending} onclick={handleConfirm}>
        {#if pending}<LoaderCircleIcon class="animate-spin" />{/if}
        {confirm}
      </AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
</AlertDialog>
