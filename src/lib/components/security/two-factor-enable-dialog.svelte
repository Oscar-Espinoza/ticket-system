<!--
  Enable 2FA in three steps: confirm
  password → add the secret to an authenticator app and enter the first code
  (that verification is what turns 2FA on) → save the backup codes, shown once.
  No QR code: that would need a QR encoder dependency; every authenticator app
  accepts the secret (and phones open the otpauth:// link directly).
  Mounted only while open; `onClose(done)` reports whether 2FA is now on.
-->
<script module lang="ts">
  function secretFromUri(uri: string): string {
    try {
      return new URL(uri).searchParams.get('secret') ?? '';
    } catch {
      return '';
    }
  }

  const groupSecret = (secret: string) => secret.replace(/(.{4})/g, '$1 ').trim();
</script>

<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { authClient } from '@/lib/svelte/auth-client';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import CopyField from '@/lib/components/integrations/copy-field.svelte';
  import Field from '@/lib/components/settings/field.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import BackupCodesDialog from './backup-codes-dialog.svelte';
  import PasswordDialog from './two-factor-password-dialog.svelte';
  import { errorMessage } from './two-factor-errors';

  let { onClose }: { onClose: (done: boolean) => void } = $props();

  let setup = $state<{ uri: string; secret: string; backupCodes: string[] } | null>(null);
  let code = $state('');
  let enabled = $state(false);
  const form = new FormRunner();

  async function start(password: string) {
    const { data, error } = await authClient.twoFactor.enable({ password });
    if (error || !data) return errorMessage(error);
    setup = { uri: data.totpURI, secret: secretFromUri(data.totpURI), backupCodes: data.backupCodes };
    return null;
  }

  async function verify() {
    const digits = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(digits)) return form.refuse(m.settings_sec_enter_code(), 'code');
    const done = await form.submit(async () => {
      const { error } = await authClient.twoFactor.verifyTotp({ code: digits });
      if (!error) return { ok: true };
      const reason = error.status === 429 ? errorMessage(error) : m.settings_sec_code_mismatch();
      return { ok: false, error: reason, field: 'code' };
    });
    if (!done) return;
    toast.success(m.settings_sec_2fa_enabled_toast());
    enabled = true;
  }
</script>

{#snippet addToApp()}
  {@const parts = m.settings_sec_add_authenticator_desc({ link: '\u0000' }).split('\u0000')}
  {parts[0]}<a href={setup?.uri}>{m.settings_sec_open_authenticator()}</a>{parts[1]}
{/snippet}

{#if !setup}
  <PasswordDialog
    title={m.settings_sec_2fa_enable_title()}
    description={m.settings_sec_confirm_password()}
    confirmLabel={m.common_continue()}
    onClose={() => onClose(false)}
    onConfirm={start}
  />
{:else if !enabled}
  <FormDialog
    {form}
    onClose={() => onClose(false)}
    title={m.settings_sec_add_authenticator()}
    description={addToApp}
    submit={m.settings_sec_verify_enable()}
    onSubmit={verify}
    settings
  >
    <Field id="two-factor-secret" label={m.settings_sec_setup_key()}>
      <CopyField id="two-factor-secret" value={groupSecret(setup.secret)} label={m.settings_sec_setup_key()} />
    </Field>
    <Field id="two-factor-uri" label={m.settings_sec_setup_link_field()}>
      <CopyField id="two-factor-uri" value={setup.uri} label={m.settings_sec_setup_link()} />
    </Field>
    <TextField
      {form}
      field="code"
      label={m.settings_sec_six_digit_code()}
      inputmode="numeric"
      autocomplete="one-time-code"
      maxlength={7}
      autofocus
      placeholder="123456"
      class="font-mono tracking-widest"
      bind:value={() => code, (typed) => (code = typed.replace(/[^\d ]/g, ''))}
    />
  </FormDialog>
{:else}
  <BackupCodesDialog
    title={m.settings_sec_save_codes()}
    description={m.settings_sec_save_codes_desc()}
    codes={setup.backupCodes}
    onClose={() => onClose(true)}
  />
{/if}
