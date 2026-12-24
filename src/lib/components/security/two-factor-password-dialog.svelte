<!-- Asks for the password before a two-factor change. Mounted only while open. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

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
  const form = new FormRunner();

  function submit() {
    if (!password) return form.refuse(m.settings_sec_enter_password(), 'password');
    return form.submit(async () => {
      const error = await onConfirm(password);
      return error ? { ok: false, error, field: 'password' } : { ok: true };
    });
  }
</script>

<FormDialog {form} {onClose} {title} {description} submit={confirmLabel} onSubmit={submit} {destructive} settings>
  <TextField
    {form}
    field="password"
    label={m.settings_sec_password()}
    type="password"
    autocomplete="current-password"
    autofocus
    bind:value={password}
  />
</FormDialog>
