<!--
  Invite panel (settings › Members, owner/admin):
  invite by email with a role, the pending email invitations (resend / copy
  link / revoke), and the reusable shareable
  link (joins as member). URLs arrive from the server page; actions refresh the
  page so lists stay fresh without local syncing.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import Link2Icon from '@lucide/svelte/icons/link-2';
  import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
  import SendIcon from '@lucide/svelte/icons/send';
  import { toast } from 'svelte-sonner';

  // The wrappers refresh the page data after they resolve.
  import { generateInviteLink, inviteByEmail, resendInvitation, revokeInvitation } from '@/lib/actions/invite';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';
  import { useProjectPermissions } from '@/lib/components/workspaces/permissions.svelte';
  import { PROJECT_ROLE_DESCRIPTION, PROJECT_ROLE_LABEL, type AssignableRole } from '@/lib/roles';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import InvitationRow from './invitation-row.svelte';
  import { announceSent, copyText } from './invite-toasts';
  import type { PendingInvitation } from './invite-panel-types';

  let {
    projectId,
    inviteUrl,
    pending = [],
  }: {
    projectId: string;
    inviteUrl: string | null;
    pending?: PendingInvitation[];
  } = $props();

  // ---- Invite by email (EmailInviteForm) ----------------------------------
  const perms = useProjectPermissions();
  const roles = $derived(perms.assignableRoles);
  const roleItems = $derived(roles.map((r) => ({
    value: r,
    label: PROJECT_ROLE_LABEL[r],
    title: PROJECT_ROLE_DESCRIPTION[r],
  })));
  let email = $state('');
  let role = $state<AssignableRole>(
    untrack(() => (perms.assignableRoles.includes('member') ? 'member' : perms.assignableRoles[0])),
  );
  const emailForm = new FormRunner();

  async function submitEmail(event: SubmitEvent) {
    event.preventDefault();
    const value = email.trim();
    if (!value) return;
    const sent = await emailForm.submit(() => inviteByEmail({ projectId, email: value, role }));
    if (!sent) return;
    email = '';
    announceSent(value, sent);
  }

  // ---- Shareable link ------------------------------------------------------
  const linkForm = new FormRunner();
  let newUrl = $state<string>();
  // Prefer the just-generated URL over the (possibly stale) server prop.
  const displayUrl = $derived(newUrl ?? inviteUrl);

  async function generateLink() {
    const hadUrl = Boolean(displayUrl);
    const made = await linkForm.submit(() => generateInviteLink({ projectId }));
    if (!made) return;
    newUrl = made.url;
    toast.success(hadUrl ? m.projects_invite_link_regenerated() : m.projects_invite_link_created());
  }
</script>

<div class="flex flex-col gap-6">
  <section>
    <h2 class="mb-1 text-base font-medium">{m.projects_invite_by_email()}</h2>
    <p class="mb-3 text-sm text-muted-foreground">
      {m.projects_invite_by_email_desc()}
    </p>
    <form onsubmit={submitEmail} class="flex flex-col gap-2 sm:flex-row">
      <Label for="invite-email" class="sr-only">{m.projects_invite_email_address()}</Label>
      <Input
        id="invite-email"
        type="email"
        autocomplete="off"
        placeholder={m.projects_invite_email_placeholder()}
        bind:value={email}
        oninput={() => emailForm.clear()}
        aria-invalid={emailForm.error ? true : undefined}
        aria-describedby={emailForm.error ? 'invite-email-error' : undefined}
        class="flex-1"
      />
      <SelectMenu class="sm:w-28" options={roleItems} bind:value={role} aria-label={m.projects_role()} />
      <Button type="submit" pending={emailForm.pending} disabled={!email.trim()}>
        {#if !emailForm.pending}<SendIcon />{/if}
        {m.projects_invite_send()}
      </Button>
    </form>
    {#if emailForm.error}
      <p id="invite-email-error" role="alert" class="mt-2 text-sm text-destructive">
        {emailForm.error}
      </p>
    {/if}
  </section>

  {#if pending.length > 0}
    <section>
      <h2 class="mb-2 text-sm font-medium text-muted-foreground">
        {m.projects_invite_pending({ count: pending.length })}
      </h2>
      <ul class="flex flex-col divide-y divide-border/60 rounded-lg border">
        {#each pending as invitation (invitation.id)}
          <InvitationRow
            {invitation}
            role={PROJECT_ROLE_LABEL[invitation.role]}
            manageable={roles.includes(invitation.role)}
            resend={() => resendInvitation({ projectId, invitationId: invitation.id })}
            revoke={() => revokeInvitation({ projectId, invitationId: invitation.id })}
          />
        {/each}
      </ul>
    </section>
  {/if}

  <section>
    <h2 class="mb-1 flex items-center gap-1.5 text-base font-medium">
      <Link2Icon class="size-4 text-muted-foreground" aria-hidden="true" />
      {m.projects_invite_shareable()}
    </h2>
    {#if displayUrl}
      <div class="flex flex-col gap-2">
        <p class="text-sm text-muted-foreground">
          {m.projects_invite_shareable_desc()}
        </p>
        <div class="flex flex-col gap-2 sm:flex-row">
          <Label for="invite-url" class="sr-only">{m.projects_invite_link()}</Label>
          <Input
            id="invite-url"
            readonly
            value={displayUrl}
            class="flex-1 font-mono text-xs"
            onfocus={(e) => e.currentTarget.select()}
          />
          <div class="flex gap-2">
            <Button type="button" variant="outline" onclick={() => void copyText(displayUrl, m.projects_invite_link())}>
              <CopyIcon />
              {m.common_copy()}
            </Button>
            <Button variant="outline" pending={linkForm.pending} onclick={generateLink}>
              {#if !linkForm.pending}<RefreshCwIcon />{/if}
              {m.projects_invite_regenerate()}
            </Button>
          </div>
        </div>
      </div>
    {:else}
      <div class="flex flex-col items-start gap-2">
        <p class="text-sm text-muted-foreground">{m.projects_invite_generate_desc()}</p>
        <Button variant="outline" pending={linkForm.pending} onclick={generateLink}>
          {#if !linkForm.pending}<Link2Icon />{/if}
          {m.projects_invite_generate()}
        </Button>
      </div>
    {/if}
    {#if linkForm.error}
      <p role="alert" class="mt-2 text-sm text-destructive">{linkForm.error}</p>
    {/if}
  </section>
</div>
