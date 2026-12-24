<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { MIN_PASSWORD_LENGTH } from '@/lib/auth-rules';
  import { authClient } from '@/lib/svelte/auth-client';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import SaveBar from './save-bar.svelte';
  import TextField from './text-field.svelte';

  let current = $state('');
  let next = $state('');
  let confirm = $state('');
  const form = new FormRunner();

  async function onsubmit(event: SubmitEvent) {
    event.preventDefault();
    const wrong = {
      current: current ? undefined : m.settings_password_enter_current(),
      next: next.length < MIN_PASSWORD_LENGTH ? m.settings_password_min({ min: MIN_PASSWORD_LENGTH }) : undefined,
      confirm: confirm === next ? undefined : m.settings_password_mismatch(),
    };
    form.errors = wrong;
    if (wrong.current || wrong.next || wrong.confirm) return;

    const done = await form.submit(async () => {
      // Better Auth checks the current password; the other sessions end, since a device may know the old one.
      const { error } = await authClient.changePassword({
        currentPassword: current,
        newPassword: next,
        revokeOtherSessions: true,
      });
      if (!error) return { ok: true };
      return error.code === 'INVALID_PASSWORD'
        ? { ok: false, error: m.settings_password_incorrect(), field: 'current' }
        : { ok: false, error: error.message ?? m.settings_password_change_failed() };
    });
    if (!done) return;
    current = next = confirm = '';
    toast.success(m.settings_password_changed_toast());
  }
</script>

<form {onsubmit} class="mt-4 flex flex-col gap-5" novalidate>
  <TextField
    {form}
    field="current"
    label={m.settings_password_current()}
    name="currentPassword"
    type="password"
    autocomplete="current-password"
    bind:value={current}
  />
  <TextField
    {form}
    field="next"
    label={m.settings_password_new()}
    hint={m.settings_password_hint({ min: MIN_PASSWORD_LENGTH })}
    name="newPassword"
    type="password"
    autocomplete="new-password"
    bind:value={next}
  />
  <TextField
    {form}
    field="confirm"
    label={m.settings_password_confirm()}
    name="confirmPassword"
    type="password"
    autocomplete="new-password"
    bind:value={confirm}
  />
  <SaveBar {form} label={m.settings_password_change()} variant="outline" />
</form>
