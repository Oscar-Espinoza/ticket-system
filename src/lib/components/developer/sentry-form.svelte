<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { connectSentry } from '@/lib/actions/developer';
  import Callout from '@/lib/components/settings/callout.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  let {
    projectId,
    onDone,
    onCancel,
  }: {
    projectId: string;
    onDone: () => void;
    onCancel?: () => void;
  } = $props();

  let secret = $state('');
  let token = $state('');
  const form = new FormRunner();

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    form.clear();
    const done = await form.submit(
      () => connectSentry({ projectId, clientSecret: secret, authToken: token }),
      m.common_error_generic(),
    );
    if (!done) return;
    toast.success(m.settings_dev_sentry_connected_toast());
    secret = '';
    token = '';
    onDone();
  }
</script>

<form onsubmit={submit} class="flex max-w-xl flex-col gap-4">
  <TextField
    label={m.settings_dev_sentry_secret()}
    hint={m.settings_dev_sentry_secret_hint()}
    type="password"
    bind:value={secret}
    autocomplete="off"
    required
    disabled={form.pending}
  />
  <TextField
    label={m.settings_dev_sentry_token()}
    hint={m.settings_dev_sentry_token_hint()}
    type="password"
    bind:value={token}
    autocomplete="off"
    disabled={form.pending}
  />
  {#if form.error}
    <Callout tone="error">{form.error}</Callout>
  {/if}
  <div class="flex gap-2">
    {#if !secret.trim()}<p class="text-xs text-muted-foreground">{m.common_sentry_required()}</p>{/if}
    <Button type="submit" pending={form.pending} disabled={!secret.trim()}>
      {m.settings_dev_sentry_connect()}
    </Button>
    {#if onCancel}
      <Button type="button" variant="ghost" onclick={onCancel} disabled={form.pending}>{m.common_cancel()}</Button>
    {/if}
  </div>
</form>
