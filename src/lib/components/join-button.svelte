<!--
  Accepts an invitation, only when pressed (opening the page never joins).
  When it works the action redirects, so nothing else happens here.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { Button } from '@/lib/components/ui/button';
  import { FormRunner, type ActionFailure } from '@/lib/svelte/action-runner.svelte';

  let {
    join,
    label,
    joining,
  }: {
    join: () => Promise<{ ok: true } | ActionFailure>;
    label: string;
    /** The label while it runs. */
    joining: string;
  } = $props();

  const form = new FormRunner();
  const error = $derived(form.error === 'Not authenticated' ? m.projects_join_error_session() : form.error);
</script>

<Button class="mt-6 w-full" pending={form.pending} onclick={() => form.submit(join)}>
  {form.pending ? joining : label}
</Button>
{#if error}
  <p role="alert" class="mt-2 text-sm text-destructive">{error}</p>
{/if}
