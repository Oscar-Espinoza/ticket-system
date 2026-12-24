<!-- Invite by email to the workspace. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { workspaceRoleAllows, type WorkspaceRole } from '@/lib/workspace-types';
  import { inviteWorkspaceMember } from '@/lib/actions/workspaces';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import Field from '@/lib/components/settings/field.svelte';
  import { Input } from '@/lib/components/ui/input';
  import { announceSent } from '@/lib/components/invite-toasts';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';

  let {
    open,
    onClose,
    workspaceId,
    viewerRole,
  }: {
    open: boolean;
    onClose: () => void;
    workspaceId: string;
    viewerRole: WorkspaceRole;
  } = $props();

  const ROLE_ITEMS = [
    { value: 'admin', label: m.projects_role_admin() },
    { value: 'member', label: m.projects_role_member() },
  ] as const;

  let email = $state('');
  let role = $state<'admin' | 'member'>('member');
  const form = new FormRunner();

  function close() {
    email = '';
    role = 'member';
    form.clear();
    onClose();
  }

  async function submit() {
    const value = email.trim();
    const result = await form.submit(() => inviteWorkspaceMember({ workspaceId, email: value, role }));
    if (!result) return;
    if (result.added) toast.success(m.projects_ws_invite_added());
    else announceSent(value, result);
    close();
  }
</script>

<FormDialog
  {form}
  {open}
  onClose={close}
  title={m.projects_ws_invite_title()}
  description={m.projects_ws_invite_desc()}
  submit={m.projects_ws_invite()}
  onSubmit={submit}
  disabled={!email.trim()}
>
  <Field {form} field="email" label={m.projects_ws_invite_email()}>
    {#snippet children(control)}
      <div class="flex gap-2">
        <Input
          {...control}
          type="email"
          autofocus
          autocomplete="off"
          bind:value={email}
          oninput={() => form.clear('email')}
          placeholder={m.projects_invite_email_placeholder()}
          class="flex-1"
        />
        {#if workspaceRoleAllows(viewerRole, 'owner')}
          <SelectMenu class="w-28" options={ROLE_ITEMS} bind:value={role} aria-label={m.projects_role()} />
        {/if}
      </div>
    {/snippet}
  </Field>
</FormDialog>
