<!-- The end of a settings form: why the save was refused, or that nothing changed yet, and the button. -->
<script lang="ts">
  import { actionErrorText } from '@/lib/action-errors';
  import { m } from '@/lib/i18n';
  import { Button } from '@/lib/components/ui/button';
  import type { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import AccessLink from './access-link.svelte';

  let {
    form,
    changed,
    label = m.common_save_changes(),
    variant = 'default',
    adminsOnly,
  }: {
    form: FormRunner;
    /** Whether there is something to save; leave out to always allow it. */
    changed?: boolean;
    label?: string;
    variant?: 'default' | 'outline';
    /** What to say when the reader's role can't save this. */
    adminsOnly?: string;
  } = $props();

  const refused = $derived(form.errors.form);
</script>

<div>
  {#if refused}
    <p class="mb-2 text-sm text-destructive" role="alert">
      {actionErrorText(refused, adminsOnly)}
      {#if refused === 'Forbidden'}<AccessLink />{/if}
    </p>
  {:else if changed === false}
    <p class="mb-2 text-xs text-muted-foreground">{m.common_unsaved()}</p>
  {/if}
  <Button type="submit" {variant} pending={form.pending} disabled={changed === false}>{label}</Button>
</div>
