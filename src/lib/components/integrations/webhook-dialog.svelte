<!-- Add / edit a webhook. Mounted while open. -->
<script lang="ts">
  import { toast } from 'svelte-sonner';

  import { createWebhook, updateWebhook, type WebhookView } from '@/lib/actions/integrations';
  import Field from '@/lib/components/settings/field.svelte';
  import { Checkbox } from '@/lib/components/ui/checkbox';
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';
  import { Switch } from '@/lib/components/ui/switch';
  import { m } from '@/lib/i18n';
  import { WEBHOOK_EVENT_TYPES } from '@/lib/integrations/event-types';
  import { ActionRunner, type ActionFailure } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';

  let {
    projectId,
    hook,
    onClose,
    onSaved,
  }: {
    projectId: string;
    hook: WebhookView | null;
    onClose: () => void;
    onSaved: (hook: WebhookView, secret?: string) => void;
  } = $props();

  type WebhookResult = { ok: true; webhook: WebhookView; secret?: string } | ActionFailure;

  // svelte-ignore state_referenced_locally
  let url = $state(hook?.url ?? '');
  // svelte-ignore state_referenced_locally
  let events = $state.raw<string[]>(hook?.events ?? []);
  // svelte-ignore state_referenced_locally
  let enabled = $state(hook?.enabled ?? true);
  let error = $state<string>();
  const request = new ActionRunner();

  async function submit() {
    const result = await request.run<WebhookResult>(
      () =>
        hook
          ? updateWebhook({ projectId, id: hook.id, url, events, enabled })
          : createWebhook({ projectId, url, events, enabled }),
      (failure) => {
        if (failure.field === 'url') error = failure.error;
        else toast.error(failure.error);
      },
    );
    if (!result) return;
    toast.success(hook ? m.settings_wh_updated_toast() : m.settings_wh_created_toast());
    onSaved(result.webhook, result.secret);
  }

  const toggleEvent = (type: string, on: boolean) =>
    (events = on ? [...events, type] : events.filter((t) => t !== type));
</script>

<FormDialog
  {onClose}
  title={hook ? m.settings_wh_edit_title() : m.settings_wh_add()}
  description={m.settings_wh_dialog_desc()}
  submit={hook ? m.common_save() : m.settings_wh_add()}
  onSubmit={submit}
  pending={request.pending}
  disabled={!url.trim()}
  settings
>
  <Field id="webhook-url" label={m.settings_wh_payload_url()} {error}>
    <Input
      id="webhook-url"
      bind:value={() => url, (v) => {
        url = v;
        error = undefined;
      }}
      placeholder={'https://example.com/hooks/tickets'}
      autocomplete="off"
      spellcheck={false}
      autofocus
      class="font-mono text-xs"
      aria-invalid={!!error}
      aria-describedby={error ? 'webhook-url-error' : undefined}
    />
  </Field>

  <fieldset class="flex flex-col gap-2">
    <legend class="mb-1 text-sm font-medium">{m.settings_wh_events()}</legend>
    <p class="mb-1 text-xs text-muted-foreground">
      {events.length === 0
        ? m.settings_wh_none_selected()
        : m.settings_wh_n_selected({ count: events.length })}
    </p>
    <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {#each WEBHOOK_EVENT_TYPES as { type, label } (type)}
        <div class="flex items-center gap-2">
          <Checkbox
            id="event-{type}"
            checked={events.includes(type)}
            onCheckedChange={(on) => toggleEvent(type, on === true)}
          />
          <Label for="event-{type}" class="font-normal">{label}</Label>
        </div>
      {/each}
    </div>
  </fieldset>

  <div class="flex items-center gap-3">
    <Switch id="webhook-enabled" size="sm" bind:checked={enabled} />
    <Label for="webhook-enabled" class="font-normal">{m.settings_wh_active()}</Label>
  </div>

  {#if !url.trim()}<p class="text-xs text-muted-foreground">{m.common_required_url()}</p>{/if}
</FormDialog>
