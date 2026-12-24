<!-- Connect / edit the workspace identity provider. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  // saveWorkspaceSso refreshes the page data after it resolves.
  import { saveWorkspaceSso } from '@/lib/actions/security';
  import CopyField from '@/lib/components/integrations/copy-field.svelte';
  import Field from '@/lib/components/settings/field.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { Button } from '@/lib/components/ui/button';
  import ChoiceToggle from '@/lib/components/choice-toggle.svelte';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import SetupNotes from './setup-notes.svelte';
  import type { Protocol, SsoProviderView, SsoUrls } from './sso-types';

  let {
    workspaceId,
    provider,
    urls,
    txtRecord,
    proofOptional,
    suggestedDomain,
    onCancel,
    onSaved,
  }: {
    workspaceId: string;
    provider: SsoProviderView | null;
    urls: SsoUrls;
    txtRecord: { label: string; value: string };
    proofOptional: boolean;
    suggestedDomain: string;
    onCancel?: () => void;
    onSaved: () => void;
  } = $props();

  const initial = untrack(() => provider);
  let protocol = $state<Protocol>(initial?.protocol ?? 'saml');
  let domain = $state(initial?.domain ?? '');
  let samlMode = $state<'metadata' | 'manual'>(
    initial?.saml && !initial.saml.hasMetadata ? 'manual' : 'metadata',
  );
  let values = $state({
    samlMetadata: '',
    samlEntryPoint: initial?.saml?.entryPoint ?? '',
    samlIssuer: initial?.protocol === 'saml' ? initial.issuer : '',
    samlCert: '',
    oidcIssuer: initial?.protocol === 'oidc' ? initial.issuer : '',
    oidcClientId: initial?.oidc?.clientId ?? '',
    oidcClientSecret: '',
  });
  const form = new FormRunner();

  const pick = <Key extends keyof typeof values>(...keys: Key[]) =>
    Object.fromEntries(keys.map((key) => [key, values[key]])) as Pick<typeof values, Key>;

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const sent =
      protocol === 'oidc'
        ? pick('oidcIssuer', 'oidcClientId', 'oidcClientSecret')
        : samlMode === 'metadata'
          ? pick('samlMetadata', 'samlIssuer')
          : pick('samlEntryPoint', 'samlIssuer', 'samlCert');
    // Read before the await: the wrapper refreshes page data before resolving,
    // so `provider` would already be the newly saved one (keep the render-time value).
    const wasConfigured = !!provider;
    const done = await form.submit(() => saveWorkspaceSso({ workspaceId, protocol, domain, ...sent }));
    if (!done) return;
    toast.success(wasConfigured ? m.settings_sec_sso_updated_toast() : m.settings_sec_sso_set_up_toast());
    onSaved();
  }

  /** After a switch: the reasons of fields that are no longer on screen go. */
  const keepErrors = (...fields: string[]) =>
    (form.errors = Object.fromEntries(fields.map((field) => [field, form.errors[field]])));

  const domainPreview = $derived(domain.trim().replace(/^@/, '') || suggestedDomain || 'acme.com');
  const keepingSamlMetadata = $derived(provider?.saml?.hasMetadata && samlMode === 'metadata');
</script>

<form onsubmit={submit} novalidate class="flex flex-col gap-6 rounded-lg border border-border px-4 py-4">
  <div class="flex items-center justify-between gap-4">
    <p class="text-sm font-medium">{provider ? m.settings_sec_sso_edit_idp() : m.settings_sec_sso_connect_idp()}</p>
    <ChoiceToggle
      label={m.settings_sec_protocol()}
      options={[
        { value: 'saml', label: 'SAML 2.0' },
        { value: 'oidc', label: 'OpenID Connect' },
      ]}
      value={protocol}
      onChange={(next) => {
        protocol = next;
        keepErrors('domain');
      }}
    />
  </div>

  <TextField
    id="sso-domain"
    {form}
    field="domain"
    label={m.settings_sec_email_domain()}
    hint={m.settings_sec_email_domain_hint()}
    placeholder={suggestedDomain || 'acme.com'}
    bind:value={domain}
    autocomplete="off"
  />

  <div class="flex flex-col gap-2 rounded-md bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
    <p>
      <span class="font-medium text-foreground">{m.settings_sec_domain_verification()}</span>
      {proofOptional
        ? m.settings_sec_dns_dev()
        : m.settings_sec_dns_prod()}
    </p>
    <p class="font-mono">
      {txtRecord.label}.{domainPreview} TXT <!-- i18n-ignore -->
    </p>
    <CopyField value={txtRecord.value} label={m.settings_sec_txt_value()} />
  </div>

  {#if protocol === 'saml'}
    <fieldset class="flex flex-col gap-3">
      <legend class="mb-2 text-sm font-medium">{m.settings_sec_give_idp()}</legend>
      <Field id="sso-acs" label={m.settings_sec_acs_url_field()}>
        <CopyField id="sso-acs" value={urls.acsUrl} label={m.settings_sec_acs_url()} />
      </Field>
      <Field id="sso-entity" label={m.settings_sec_entity_field()}>
        <CopyField id="sso-entity" value={urls.spEntityId} label={m.settings_sec_entity_id()} />
      </Field>
      <p class="text-xs text-muted-foreground">
        {m.settings_sec_nameid_note()}
      </p>
    </fieldset>

    <fieldset class="flex flex-col gap-3">
      <legend class="mb-2 flex w-full items-center justify-between gap-4 text-sm font-medium">
        {m.settings_sec_from_idp()}
        <ChoiceToggle
          label={m.settings_sec_saml_config()}
          options={[
            { value: 'metadata', label: m.settings_sec_metadata_xml() },
            { value: 'manual', label: m.settings_sec_manual() },
          ]}
          value={samlMode}
          onChange={(next) => {
            samlMode = next;
            keepErrors('domain', 'samlIssuer');
          }}
          outline={false}
        />
      </legend>
      {#if samlMode === 'metadata'}
        <TextField
          {form}
          field="samlMetadata"
          label={m.settings_sec_idp_metadata_xml()}
          hint={keepingSamlMetadata ? m.settings_sec_keep_metadata() : m.settings_sec_metadata_hint()}
          bind:value={values.samlMetadata}
          multiline
          rows={5}
          spellcheck={false}
          class="font-mono text-xs"
          placeholder={'<md:EntityDescriptor entityID="…">'}
        />
      {:else}
        <TextField
          {form}
          field="samlEntryPoint"
          label={m.settings_sec_sso_url()}
          bind:value={values.samlEntryPoint}
          placeholder={'https://acme.okta.com/app/…/sso/saml'}
        />
        <TextField
          {form}
          field="samlCert"
          label={m.settings_sec_x509()}
          hint={provider?.saml?.hasCert ? m.settings_sec_keep_cert() : undefined}
          bind:value={values.samlCert}
          multiline
          rows={4}
          spellcheck={false}
          class="font-mono text-xs"
          placeholder={'-----BEGIN CERTIFICATE-----'}
        />
      {/if}
      <TextField
        {form}
        field="samlIssuer"
        label={m.settings_sec_idp_issuer()}
        hint={samlMode === 'metadata' ? m.settings_sec_issuer_optional() : undefined}
        bind:value={values.samlIssuer}
        placeholder={'http://www.okta.com/exk…'}
      />
    </fieldset>
  {:else}
    <fieldset class="flex flex-col gap-3">
      <legend class="mb-2 text-sm font-medium">{m.settings_sec_give_this_idp()}</legend>
      <Field id="sso-redirect" label={m.settings_sec_redirect_field()}>
        <CopyField id="sso-redirect" value={urls.oidcRedirectUri} label={m.settings_sec_redirect_uri()} />
      </Field>
    </fieldset>
    <fieldset class="flex flex-col gap-3">
      <legend class="mb-2 text-sm font-medium">{m.settings_sec_from_idp()}</legend>
      <TextField
        {form}
        field="oidcIssuer"
        label={m.settings_sec_issuer_url()}
        hint={m.settings_sec_issuer_hint()}
        bind:value={values.oidcIssuer}
        placeholder={'https://acme.okta.com or https://keycloak.acme.com/realms/acme'}
      />
      <TextField
        {form}
        field="oidcClientId"
        label={m.settings_sec_client_id()}
        bind:value={values.oidcClientId}
        autocomplete="off"
      />
      <TextField
        {form}
        field="oidcClientSecret"
        label={m.settings_sec_client_secret()}
        hint={provider?.oidc?.hasSecret ? m.settings_sec_keep_secret() : undefined}
        bind:value={values.oidcClientSecret}
        type="password"
        autocomplete="new-password"
        placeholder={provider?.oidc?.hasSecret ? '••••••••' : undefined}
      />
    </fieldset>
  {/if}

  <SetupNotes {protocol} />

  {#if form.error}<p role="alert" class="text-sm text-destructive">{form.error}</p>{/if}

  <div class="flex justify-end gap-2">
    {#if onCancel}
      <Button type="button" variant="ghost" onclick={onCancel}>{m.common_cancel()}</Button>
    {/if}
    <Button type="submit" pending={form.pending}>
      {provider ? m.common_save_changes() : m.settings_sec_save_turn_on()}
    </Button>
  </div>
</form>
