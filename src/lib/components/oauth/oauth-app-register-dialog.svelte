<!--
  "Register OAuth app" dialog. Mounted only while open.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { createOAuthApp } from '@/lib/actions/oauth-apps';
  import Field from '@/lib/components/settings/field.svelte';
  import { Input } from '@/lib/components/ui/input';
  import { RadioGroup, RadioGroupItem } from '@/lib/components/ui/radio-group';
  import { Textarea } from '@/lib/components/ui/textarea';
  import { APP_NAME_MAX, REDIRECT_URIS_MAX, type OAuthAppView } from '@/lib/oauth-model';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';

  let {
    onClose,
    onCreated,
  }: {
    onClose: () => void;
    onCreated: (app: OAuthAppView, secret: string | null) => void;
  } = $props();

  let name = $state('');
  let redirectUris = $state('');
  let homepageUrl = $state('');
  let logoUrl = $state('');
  let kind = $state<'confidential' | 'public'>('confidential');
  let errors = $state<Partial<Record<string, string>>>({});
  const request = new ActionRunner();

  async function submit() {
    const result = await request.run(
      () => createOAuthApp({ name, redirectUris, homepageUrl, logoUrl, kind }),
      (failure) => {
        if (failure.field) errors = { [failure.field]: failure.error };
        else toast.error(failure.error);
      },
    );
    if (result) onCreated(result.app, result.clientSecret);
  }

  const clear = (field: string) => (errors = { ...errors, [field]: undefined });
</script>

<FormDialog
  {onClose}
  title={m.settings_oauth_register_title()}
  description={m.settings_oauth_register_desc()}
  submit={m.settings_oauth_register_app()}
  onSubmit={submit}
  pending={request.pending}
  disabled={!name.trim() || !redirectUris.trim()}
  settings
>
  <Field id="oauth-name" label={m.common_name()} error={errors.name}>
    <Input
      id="oauth-name"
      bind:value={name}
      oninput={() => clear('name')}
      maxlength={APP_NAME_MAX}
      autofocus
      autocomplete="off"
      aria-invalid={!!errors.name}
    />
  </Field>

  <Field id="oauth-redirects" label={m.settings_oauth_redirect_uris()} hint={m.settings_oauth_redirect_hint({ max: REDIRECT_URIS_MAX })} error={errors.redirectUris}>
    <Textarea
      id="oauth-redirects"
      bind:value={redirectUris}
      oninput={() => clear('redirectUris')}
      rows={3}
      spellcheck={false}
      placeholder={'https://example.com/oauth/callback'}
      class="font-mono text-xs"
      aria-invalid={!!errors.redirectUris}
    />
  </Field>

  <div class="grid gap-4 sm:grid-cols-2">
    <Field id="oauth-homepage" label={m.settings_oauth_homepage()} error={errors.homepageUrl}>
      <Input
        id="oauth-homepage"
        bind:value={homepageUrl}
        oninput={() => clear('homepageUrl')}
        placeholder={'https://example.com'}
        autocomplete="off"
        aria-invalid={!!errors.homepageUrl}
      />
    </Field>
    <Field id="oauth-logo" label={m.settings_oauth_logo_url()} error={errors.logoUrl}>
      <Input
        id="oauth-logo"
        bind:value={logoUrl}
        oninput={() => clear('logoUrl')}
        placeholder={'https://example.com/logo.png'}
        autocomplete="off"
        aria-invalid={!!errors.logoUrl}
      />
    </Field>
  </div>

  <fieldset class="flex flex-col gap-2">
    <legend class="mb-1 text-sm font-medium">{m.settings_oauth_app_type()}</legend>
    <RadioGroup bind:value={() => kind, (v) => (kind = v as typeof kind)}>
      <label class="flex items-start gap-2.5 text-sm">
        <RadioGroupItem value="confidential" class="mt-0.5" />
        <span>
          {m.settings_oauth_confidential()}
          <span class="block text-xs text-muted-foreground">{m.settings_oauth_confidential_desc()}</span>
        </span>
      </label>
      <label class="flex items-start gap-2.5 text-sm">
        <RadioGroupItem value="public" class="mt-0.5" />
        <span>
          {m.settings_oauth_public()}
          <span class="block text-xs text-muted-foreground">
            {m.settings_oauth_public_desc()}
          </span>
        </span>
      </label>
    </RadioGroup>
  </fieldset>
</FormDialog>
