<!--
  Label, control and hint of one form field, or why it was refused. With `form` and `field` it finds the
  reason by itself; the control gets its id and ARIA attributes from the snippet's argument.
-->
<script module lang="ts">
  export type FieldControl = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string };
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';

  import { Label } from '@/lib/components/ui/label';
  import type { FormRunner } from '@/lib/svelte/action-runner.svelte';

  const uid = $props.id();
  let {
    id = uid,
    label,
    hint,
    form,
    field = '',
    children,
  }: {
    id?: string;
    /** Plain text, or a snippet for rich content. */
    label: string | Snippet;
    hint?: string | Snippet;
    form?: FormRunner;
    /** The field's name in the action's answer. */
    field?: string;
    children: Snippet<[FieldControl]>;
  } = $props();

  const error = $derived(form?.errors[field]);
  const control: FieldControl = $derived({
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined,
  });

  $effect.pre(() => (field ? form?.place(field) : undefined));
</script>

{#snippet text(content: string | Snippet)}
  {#if typeof content === 'string'}{content}{:else}{@render content()}{/if}
{/snippet}

<div class="flex flex-col gap-1.5">
  <Label for={id}>{@render text(label)}</Label>
  {@render children(control)}
  {#if error}
    <p id="{id}-error" role="alert" class="text-xs text-destructive">{error}</p>
  {:else if hint}
    <p id="{id}-hint" class="text-xs text-muted-foreground">{@render text(hint)}</p>
  {/if}
</div>
