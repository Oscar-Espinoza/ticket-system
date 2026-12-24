<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { connectSentry } from '@/lib/actions/developer';
  import Callout from '@/lib/components/settings/callout.svelte';
  import Field from '@/lib/components/settings/field.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { Input } from '@/lib/components/ui/input';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';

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
  let error = $state<string | null>(null);
  const request = new ActionRunner();

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    error = null;
    const done = await request.run(
      () => connectSentry({ projectId, clientSecret: secret, authToken: token }),
      (failure) => (error = failure.error),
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
  <Field
    id="sentry-secret"
    label={m.settings_dev_sentry_secret()}
    hint={m.settings_dev_sentry_secret_hint()}
  >
    <Input
      id="sentry-secret"
      type="password"
      bind:value={secret}
      autocomplete="off"
      required
      disabled={request.pending}
    />
  </Field>
  <Field
    id="sentry-token"
    label={m.settings_dev_sentry_token()}
    hint={m.settings_dev_sentry_token_hint()}
  >
    <Input
      id="sentry-token"
      type="password"
      bind:value={token}
      autocomplete="off"
      disabled={request.pending}
    />
  </Field>
  {#if error}
    <Callout tone="error">{error}</Callout>
  {/if}
  <div class="flex gap-2">
    {#if !secret.trim()}<p class="text-xs text-muted-foreground">{m.common_sentry_required()}</p>{/if}
    <Button type="submit" pending={request.pending} disabled={!secret.trim()}>
      {m.settings_dev_sentry_connect()}
    </Button>
    {#if onCancel}
      <Button type="button" variant="ghost" onclick={onCancel} disabled={request.pending}>{m.common_cancel()}</Button>
    {/if}
  </div>
</form>
