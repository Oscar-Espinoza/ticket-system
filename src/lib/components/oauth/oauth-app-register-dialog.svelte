<!--
  "Register OAuth app" dialog. Mounted only while open.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';

  import { createOAuthApp } from '@/lib/actions/oauth-apps';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { RadioGroup, RadioGroupItem } from '@/lib/components/ui/radio-group';
  import { APP_NAME_MAX, REDIRECT_URIS_MAX, type OAuthAppView } from '@/lib/oauth-model';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  let {
    onClose,
    onCreated,
  }: {
    onClose: () => void;
    onCreated: (app: OAuthAppView, secret: string | null) => void;
  } = $props();

  const KINDS = [
    { value: 'confidential', label: m.settings_oauth_confidential(), hint: m.settings_oauth_confidential_desc() },
    { value: 'public', label: m.settings_oauth_public(), hint: m.settings_oauth_public_desc() },
  ];

  let name = $state('');
  let redirectUris = $state('');
  let homepageUrl = $state('');
  let logoUrl = $state('');
  let kind = $state<'confidential' | 'public'>('confidential');
  const form = new FormRunner();

  async function submit() {
    const created = await form.submit(() => createOAuthApp({ name, redirectUris, homepageUrl, logoUrl, kind }));
    if (created) onCreated(created.app, created.clientSecret);
  }
</script>

<FormDialog
  {form}
  {onClose}
  title={m.settings_oauth_register_title()}
  description={m.settings_oauth_register_desc()}
  submit={m.settings_oauth_register_app()}
  onSubmit={submit}
  disabled={!name.trim() || !redirectUris.trim()}
  settings
>
  <TextField
    {form}
    field="name"
    label={m.common_name()}
    bind:value={name}
    maxlength={APP_NAME_MAX}
    autofocus
    autocomplete="off"
  />
  <TextField
    {form}
    field="redirectUris"
    label={m.settings_oauth_redirect_uris()}
    hint={m.settings_oauth_redirect_hint({ max: REDIRECT_URIS_MAX })}
    bind:value={redirectUris}
    multiline
    rows={3}
    spellcheck={false}
    placeholder={'https://example.com/oauth/callback'}
    class="font-mono text-xs"
  />
  <div class="grid gap-4 sm:grid-cols-2">
    <TextField
      {form}
      field="homepageUrl"
      label={m.settings_oauth_homepage()}
      bind:value={homepageUrl}
      placeholder={'https://example.com'}
      autocomplete="off"
    />
    <TextField
      {form}
      field="logoUrl"
      label={m.settings_oauth_logo_url()}
      bind:value={logoUrl}
      placeholder={'https://example.com/logo.png'}
      autocomplete="off"
    />
  </div>

  <fieldset class="flex flex-col gap-2">
    <legend class="mb-1 text-sm font-medium">{m.settings_oauth_app_type()}</legend>
    <RadioGroup bind:value={() => kind, (v) => (kind = v as typeof kind)}>
      {#each KINDS as { value, label, hint } (value)}
        <label class="flex items-start gap-2.5 text-sm">
          <RadioGroupItem {value} class="mt-0.5" />
          <span>
            {label}
            <span class="block text-xs text-muted-foreground">{hint}</span>
          </span>
        </label>
      {/each}
    </RadioGroup>
  </fieldset>
</FormDialog>
