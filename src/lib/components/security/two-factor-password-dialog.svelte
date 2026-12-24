<!--
  Password confirmation dialog,
  used to disable 2FA and to regenerate backup codes. Mounted only while open.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import FormDialog from '@/lib/components/form-dialog.svelte';

  import PasswordField from './two-factor-password-field.svelte';

  let {
    title,
    description,
    confirmLabel,
    destructive,
    onClose,
    onConfirm,
  }: {
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onClose: () => void;
    /** Resolves to an error message, or null on success. */
    onConfirm: (password: string) => Promise<string | null>;
  } = $props();

  let password = $state('');
  let error = $state<string>();
  let pending = $state(false);

  async function submit() {
    if (!password) {
      error = m.settings_sec_enter_password();
      return;
    }
    pending = true;
    const message = await onConfirm(password);
    pending = false;
    if (message) error = message;
  }
</script>

<FormDialog
  {onClose}
  {title}
  {description}
  submit={confirmLabel}
  onSubmit={submit}
  {pending}
  {destructive}
  settings
>
  <PasswordField
    value={password}
    {error}
    onChange={(v) => {
      password = v;
      error = undefined;
    }}
  />
</FormDialog>
