<!--
  Workspace header "…" menu: rename (admin), leave (non-owner), delete (owner,
  confirm by typing the name). Leave and delete redirect server-side.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  // Placeholder swapped for the workspace name in bold (messages can't hold markup).
  const NAME_MARK = '\u0001';

  import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import PencilIcon from '@lucide/svelte/icons/pencil';
  import Trash2Icon from '@lucide/svelte/icons/trash-2';
  import { toast } from 'svelte-sonner';

  import { workspaceRoleAllows, type WorkspaceRole } from '@/lib/workspace-types';
  import { deleteWorkspace, leaveWorkspace, renameWorkspace } from '@/lib/actions/workspaces';
  import { Button } from '@/lib/components/ui/button';
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from '@/lib/components/ui/dropdown-menu';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';

  type DialogKind = 'rename' | 'leave' | 'delete' | null;

  let { workspace, role }: { workspace: { id: string; name: string }; role: WorkspaceRole } = $props();

  let dialog = $state<DialogKind>(null);
  let value = $state('');
  const form = new FormRunner();
  const isAdmin = $derived(workspaceRoleAllows(role, 'admin'));

  const text = $derived(
    dialog === 'rename'
      ? { title: m.projects_ws_rename_title(), description: m.projects_ws_rename_desc(), submit: m.common_save() }
      : dialog === 'delete'
        ? {
            title: m.projects_ws_delete_title({ name: workspace.name }),
            description: m.projects_ws_delete_desc(),
            submit: m.projects_ws_delete(),
          }
        : {
            title: m.projects_ws_leave_title({ name: workspace.name }),
            description: m.projects_ws_leave_desc(),
            submit: m.projects_ws_leave(),
          },
  );

  function open(kind: DialogKind) {
    value = kind === 'rename' ? workspace.name : '';
    form.clear();
    dialog = kind;
  }

  async function run() {
    const id = workspace.id;
    // Leave and delete redirect when they work, so only a rename gets past `done`.
    const done = await form.submit(() =>
      dialog === 'rename'
        ? renameWorkspace({ workspaceId: id, name: value })
        : dialog === 'delete'
          ? deleteWorkspace({ workspaceId: id, confirm: value })
          : leaveWorkspace({ workspaceId: id }),
    );
    if (!done) return;
    toast.success(m.projects_ws_renamed());
    dialog = null;
  }
</script>

<DropdownMenu>
  <DropdownMenuTrigger>
    {#snippet child({ props })}
      <Button {...props} variant="ghost" size="icon-sm" aria-label={m.projects_ws_actions()}>
        <EllipsisIcon />
      </Button>
    {/snippet}
  </DropdownMenuTrigger>
  <DropdownMenuContent align="end">
    {#if isAdmin}
      <DropdownMenuItem onSelect={() => open('rename')}>
        <PencilIcon />
        {m.projects_ws_rename_item()}
      </DropdownMenuItem>
    {/if}
    {#if role !== 'owner'}
      <DropdownMenuItem onSelect={() => open('leave')}>
        <LogOutIcon />
        {m.projects_ws_leave_item()}
      </DropdownMenuItem>
    {/if}
    {#if role === 'owner'}
      {#if isAdmin}<DropdownMenuSeparator />{/if}
      <DropdownMenuItem variant="destructive" onSelect={() => open('delete')}>
        <Trash2Icon />
        {m.projects_ws_delete_item()}
      </DropdownMenuItem>
    {/if}
  </DropdownMenuContent>
</DropdownMenu>

{#snippet confirmLabel()}
  {#each m.projects_ws_type_to_confirm({ name: NAME_MARK }).split(NAME_MARK) as part, i (i)}{#if i > 0}<strong>{workspace.name}</strong>{/if}{part}{/each}
{/snippet}

<FormDialog
  {form}
  open={dialog !== null}
  onClose={() => (dialog = null)}
  title={text.title}
  description={text.description}
  submit={text.submit}
  onSubmit={run}
  disabled={(dialog === 'delete' && value.trim() !== workspace.name) || (dialog === 'rename' && !value.trim())}
  destructive={dialog !== 'rename'}
>
  {#if dialog !== 'leave'}
    <TextField
      {form}
      field={dialog === 'delete' ? 'confirm' : 'name'}
      label={dialog === 'delete' ? confirmLabel : m.common_name()}
      bind:value
      autofocus
      maxlength={60}
    />
  {/if}
</FormDialog>
