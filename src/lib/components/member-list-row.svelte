<!-- One member row of MemberList. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import CrownIcon from '@lucide/svelte/icons/crown';
  import MoreHorizontalIcon from '@lucide/svelte/icons/ellipsis';
  import UserMinusIcon from '@lucide/svelte/icons/user-minus';
  import { toast } from 'svelte-sonner';

  import { Avatar, LabelChip } from '@/lib/components/ui-icons';
  import { Button } from '@/lib/components/ui/button';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from '@/lib/components/ui/dropdown-menu';
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/lib/components/ui/select';
  // The wrappers refresh the page data after they resolve.
  import { removeMember, transferOwnership, updateMemberRole } from '@/lib/actions/members';
  import { useProjectPermissions } from '@/lib/components/workspaces/permissions.svelte';
  import { PROJECT_ROLE_DESCRIPTION, PROJECT_ROLE_LABEL, type ProjectRole } from '@/lib/roles';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import type { MemberListMember } from './member-list-types';

  let {
    member,
    isSelf,
    projectId,
  }: {
    member: MemberListMember;
    isSelf: boolean;
    projectId: string;
  } = $props();

  const perms = useProjectPermissions();
  const request = new ActionRunner();
  let dialog = $state<'remove' | 'transfer' | null>(null);

  const canManage = $derived(!isSelf && perms.canManage(member.role));
  const canTransfer = $derived(perms.isOwner && !isSelf);
  const roleItems = $derived(perms.assignableRoles.map((role) => ({ value: role, label: PROJECT_ROLE_LABEL[role] })));

  // Placeholder swapped for the member's name in bold (messages can't hold markup).
  const NAME_MARK = '\u0001';

  async function changeRole(next: string) {
    const role = next as ProjectRole;
    const done = await request.run(() => updateMemberRole({ projectId, memberId: member.id, role }));
    if (!done) return;
    toast.success(m.projects_member_now_role({ name: member.name, role: PROJECT_ROLE_LABEL[role].toLowerCase() }));
  }

  async function remove() {
    const formData = new FormData();
    formData.set('projectId', projectId);
    formData.set('memberId', member.id);
    const done = await request.run(async () => {
      const error = (await removeMember({}, formData)).errors?.server;
      return error ? { ok: false as const, error } : { ok: true as const };
    });
    if (done) toast.success(m.projects_member_removed({ name: member.name }));
  }

  async function transfer() {
    const done = await request.run(() => transferOwnership({ projectId, memberId: member.id }));
    if (done) toast.success(m.projects_member_now_owns({ name: member.name }));
  }
</script>

{#snippet boldName(text: string)}{#each text.split(NAME_MARK) as part, i (i)}{#if i > 0}<strong>{member.name}</strong>{/if}{part}{/each}{/snippet}

<li class="flex min-h-12 items-center gap-3 px-3 py-2">
  <a
    href={`/dashboard/people/${member.userId}`}
    class="flex min-w-0 flex-1 items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    <Avatar name={member.name} src={member.image} />
    <span class="min-w-0">
      <span class="block truncate text-sm font-medium hover:underline">
        {member.name}{#if isSelf}<span class="ml-1.5 font-normal text-muted-foreground">{m.projects_you()}</span>{/if}
      </span>
      {#if member.email}
        <span class="block truncate text-xs text-muted-foreground">{member.email}</span>
      {/if}
    </span>
  </a>

  {#if canManage}
    <!-- Controlled: the trigger keeps showing the server role until the refresh lands. -->
    <Select
      items={roleItems}
      bind:value={() => member.role, (v) => v && v !== member.role && changeRole(v)}
      disabled={request.pending}
    >
      <SelectTrigger size="sm" class="w-28" aria-label={m.projects_member_role_of({ name: member.name })}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {#each perms.assignableRoles as role (role)}
          <SelectItem value={role} title={PROJECT_ROLE_DESCRIPTION[role]}>
            {PROJECT_ROLE_LABEL[role]}
          </SelectItem>
        {/each}
      </SelectContent>
    </Select>
  {:else}
    <LabelChip color={member.role === 'owner' ? 'primary' : 'default'} title={PROJECT_ROLE_DESCRIPTION[member.role]}>
      {PROJECT_ROLE_LABEL[member.role]}
    </LabelChip>
  {/if}

  {#if canManage || canTransfer}
    <DropdownMenu>
      <DropdownMenuTrigger>
        {#snippet child({ props })}
          <Button
            {...props}
            variant="ghost"
            size="icon-sm"
            aria-label={m.projects_member_more_actions({ name: member.name })}
            disabled={request.pending}
          >
            <MoreHorizontalIcon />
          </Button>
        {/snippet}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {#if canTransfer}
          <DropdownMenuItem onSelect={() => (dialog = 'transfer')}>
            <CrownIcon />
            {m.projects_transfer_ownership()}
          </DropdownMenuItem>
        {/if}
        {#if canManage}
          <DropdownMenuItem variant="destructive" onSelect={() => (dialog = 'remove')}>
            <UserMinusIcon />
            {m.projects_remove_from_project()}
          </DropdownMenuItem>
        {/if}
      </DropdownMenuContent>
    </DropdownMenu>
  {:else}
    <!-- Keeps the role column aligned with rows that have a menu. -->
    <span class="size-7 shrink-0" aria-hidden="true"></span>
  {/if}

  <ConfirmDialog
    bind:open={() => dialog !== null, (open) => !open && (dialog = null)}
    title={dialog === 'transfer' ? m.projects_transfer_title() : m.projects_remove_member_title()}
    confirm={dialog === 'transfer' ? m.projects_transfer_ownership() : m.projects_remove_member()}
    onConfirm={() => (dialog === 'transfer' ? transfer() : remove())}
    variant={dialog === 'transfer' ? 'default' : 'destructive'}
    size="default"
    pending={request.pending}
  >
    {#snippet description()}
      {@render boldName(
        dialog === 'transfer'
          ? m.projects_transfer_desc({ name: NAME_MARK })
          : m.projects_remove_member_desc({ name: NAME_MARK }),
      )}
    {/snippet}
  </ConfirmDialog>
</li>
