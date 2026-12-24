<!--
  Workspace → Security → SCIM provisioning:
  one bearer token per workspace, shown once (stored hashed), rotate or revoke
  any time.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
  import UsersIcon from '@lucide/svelte/icons/users';
  import { toast } from 'svelte-sonner';

  // Both wrappers refresh the page data after they resolve.
  import { generateScimToken, revokeScimToken } from '@/lib/actions/security';
  import CopyField from '@/lib/components/integrations/copy-field.svelte';
  import Field from '@/lib/components/settings/field.svelte';
  import { Button } from '@/lib/components/ui/button';
  import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
  } from '@/lib/components/ui/dialog';
  import { LabelChip } from '@/lib/components/ui-icons';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';
  import ScimNotes from './scim-notes.svelte';

  let {
    workspaceId,
    configured: initialConfigured,
    baseUrl,
  }: {
    workspaceId: string;
    configured: boolean;
    baseUrl: string;
  } = $props();

  let configured = $state(untrack(() => initialConfigured));
  let token = $state<string | null>(null);
  let confirm = $state<'rotate' | 'revoke' | null>(null);
  const request = new ActionRunner();

  async function generate() {
    const result = await request.run(() => generateScimToken({ workspaceId }));
    if (!result) return;
    configured = true;
    token = result.token;
  }

  async function revoke() {
    const done = await request.run(() => revokeScimToken({ workspaceId }));
    if (!done) return;
    configured = false;
    toast.success(m.settings_sec_scim_revoked_toast());
  }
</script>

<div class="flex flex-col gap-4">
  <div class="flex items-start gap-3 rounded-lg border border-border px-4 py-3">
    <span
      aria-hidden="true"
      class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
    >
      <UsersIcon class="size-4" />
    </span>
    <div class="min-w-0 flex-1">
      <p class="flex items-center gap-2 text-sm font-medium">
        SCIM 2.0 <!-- i18n-ignore -->
        {#if configured}<LabelChip color="done">{m.settings_sec_active()}</LabelChip>{:else}<LabelChip>{m.settings_sec_off()}</LabelChip>{/if}
      </p>
      <p class="mt-0.5 text-sm text-muted-foreground">
        {m.settings_sec_scim_desc()}
      </p>
    </div>
    {#if configured}
      <Button variant="outline" size="sm" disabled={request.pending} onclick={() => (confirm = 'rotate')}>
        <RefreshCwIcon />
        {m.settings_sec_rotate_token()}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="text-destructive hover:text-destructive"
        disabled={request.pending}
        onclick={() => (confirm = 'revoke')}
      >
        {m.settings_sec_revoke()}
      </Button>
    {:else}
      <Button size="sm" pending={request.pending} onclick={generate}>
        {m.settings_sec_generate_token()}
      </Button>
    {/if}
  </div>

  <Field id="scim-base-url" label={m.settings_sec_scim_base_url()}>
    <CopyField id="scim-base-url" value={baseUrl} label={m.settings_sec_base_url()} />
  </Field>

  <ScimNotes {baseUrl} />

  <Dialog open={!!token} onOpenChange={(open) => !open && (token = null)}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{m.settings_sec_scim_copy_title()}</DialogTitle>
        <DialogDescription>
          {m.settings_sec_scim_copy_desc()}
        </DialogDescription>
      </DialogHeader>
      {#if token}<CopyField value={token} label={m.settings_sec_scim_token()} />{/if}
      <DialogFooter>
        <Button onclick={() => (token = null)}>{m.common_done()}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <ConfirmDialog
    bind:open={() => !!confirm, (open) => !open && (confirm = null)}
    title={confirm === 'rotate' ? m.settings_sec_scim_rotate_title() : m.settings_sec_scim_revoke_title()}
    description={confirm === 'rotate' ? m.settings_sec_scim_rotate_desc() : m.settings_sec_scim_revoke_desc()}
    confirm={confirm === 'rotate' ? m.settings_sec_rotate() : m.settings_sec_revoke()}
    onConfirm={() => (confirm === 'rotate' ? generate() : revoke())}
    variant={confirm === 'revoke' ? 'destructive' : 'default'}
  />
</div>
