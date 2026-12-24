<!-- Name a new API key. Mounted while open. -->
<script lang="ts">
  import { m } from '@/lib/i18n';

  import { createApiKey, type ApiKeyView } from '@/lib/actions/api-keys';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  let {
    onClose,
    onCreated,
  }: {
    onClose: () => void;
    onCreated: (apiKey: ApiKeyView, key: string) => void;
  } = $props();

  let name = $state('');
  const form = new FormRunner();

  async function submit() {
    const created = await form.submit(() => createApiKey({ name }));
    if (created) onCreated(created.apiKey, created.key);
  }
</script>

<FormDialog
  {form}
  {onClose}
  title={m.settings_int_create_key_title()}
  description={m.settings_int_create_key_desc()}
  submit={m.settings_int_create_key()}
  onSubmit={submit}
  disabled={!name.trim()}
  settings
>
  <TextField
    {form}
    field="name"
    label={m.common_name()}
    hint={m.settings_int_key_name_hint()}
    bind:value={name}
    maxlength={60}
    autofocus
    autocomplete="off"
  />
  {#if !name.trim()}<p class="text-xs text-muted-foreground">{m.common_required_name()}</p>{/if}
</FormDialog>
