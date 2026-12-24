<!-- Invite by email to the workspace. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { workspaceRoleAllows, type WorkspaceRole } from '@/lib/workspace-types';
  import { inviteWorkspaceMember } from '@/lib/actions/workspaces';
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/lib/components/ui/select';
  import { announceSent } from '@/lib/components/invite-toasts';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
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
  ];

  let email = $state('');
  let role = $state<'admin' | 'member'>('member');
  let error = $state<string | null>(null);
  const request = new ActionRunner();

  function close() {
    email = '';
    role = 'member';
    error = null;
    onClose();
  }

  async function submit() {
    const value = email.trim();
    const result = await request.run(
      () => inviteWorkspaceMember({ workspaceId, email: value, role }),
      (failure) => (error = failure.error),
    );
    if (!result) return;
    if (result.added) toast.success(m.projects_ws_invite_added());
    else announceSent(value, result);
    close();
  }
</script>

<FormDialog
  {open}
  onClose={close}
  title={m.projects_ws_invite_title()}
  description={m.projects_ws_invite_desc()}
  submit={m.projects_ws_invite()}
  onSubmit={submit}
  pending={request.pending}
  disabled={!email.trim()}
  {error}
>
  <div class="flex flex-col gap-1.5">
    <Label for="ws-invite-email">{m.projects_ws_invite_email()}</Label>
    <div class="flex gap-2">
      <Input
        id="ws-invite-email"
        type="email"
        autofocus
        autocomplete="off"
        bind:value={() => email, (v) => {
          email = v;
          error = null;
        }}
        placeholder={m.projects_invite_email_placeholder()}
        aria-invalid={error ? true : undefined}
        class="flex-1"
      />
      {#if workspaceRoleAllows(viewerRole, 'owner')}
        <Select items={ROLE_ITEMS} bind:value={() => role, (v) => (role = v as 'admin' | 'member')}>
          <SelectTrigger class="w-28" aria-label={m.projects_role()}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="admin">{m.projects_role_admin()}</SelectItem>
            <SelectItem value="member">{m.projects_role_member()}</SelectItem>
          </SelectContent>
        </Select>
      {/if}
    </div>
  </div>
</FormDialog>
