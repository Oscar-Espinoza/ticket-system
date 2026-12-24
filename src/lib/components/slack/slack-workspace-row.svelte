<!-- One installed Slack workspace: where unlinked Asks land, uninstall. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { setSlackDefaultProject, uninstallSlack } from '@/lib/actions/settings-slack';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { Label } from '@/lib/components/ui/label';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';
  import type { SlackAdminProject, SlackWorkspace } from './slack-types';

  let { workspace, adminProjects }: { workspace: SlackWorkspace; adminProjects: SlackAdminProject[] } = $props();

  // svelte-ignore state_referenced_locally
  let value = $state(workspace.defaultProject?.id ?? null);
  let confirming = $state(false);
  const saving = new ActionRunner();
  const removing = new ActionRunner();

  // Keep the current default selectable even when the viewer doesn't admin it.
  const options = $derived.by(() => {
    const current = workspace.defaultProject;
    const unlisted = current && !adminProjects.some((p) => p.id === current.id) ? [current] : [];
    return [
      { value: null, label: m.settings_slack_nowhere_linked() },
      ...unlisted.map((p) => ({ value: p.id, label: p.name, disabled: true })),
      ...adminProjects.map((p) => ({ value: p.id, label: p.name })),
    ];
  });

  async function change(projectId: string | null) {
    const previous = value;
    value = projectId;
    const done = await saving.run(() => setSlackDefaultProject({ teamId: workspace.teamId, projectId }));
    if (done) toast.success(projectId ? m.settings_slack_default_updated_toast() : m.settings_slack_asks_linked_only_toast());
    else value = previous;
  }

  async function uninstall() {
    const done = await removing.run(() => uninstallSlack({ teamId: workspace.teamId }));
    if (done) toast.success(m.settings_slack_removed_toast({ name: workspace.teamName }));
  }

  const selectId = $derived(`slack-default-${workspace.teamId}`);
</script>

<li class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
  <div class="min-w-0 flex-1">
    <p class="truncate text-sm font-medium">{workspace.teamName}</p>
    <p class="truncate text-xs text-muted-foreground">
      {workspace.installedByName
        ? m.settings_slack_installed_by({ name: workspace.installedByName })
        : m.settings_slack_installed()}
    </p>
  </div>
  <div class="flex items-center gap-2">
    {#if workspace.canManage}
      <Label for={selectId} class="text-xs font-normal text-muted-foreground">{m.settings_slack_unlinked_go_to()}</Label>
    {:else}
      <span class="text-xs text-muted-foreground">{m.settings_slack_unlinked_go_to()}</span>
    {/if}
    {#if workspace.canManage}
      <SelectMenu id={selectId} size="sm" class="w-48" {options} {value} onChange={change} disabled={saving.pending} />
    {:else}
      <span class="text-sm">{workspace.defaultProject?.name ?? m.settings_slack_nowhere()}</span>
    {/if}
  </div>
  {#if workspace.canManage}
    <Button
      size="sm"
      variant="ghost"
      class="text-muted-foreground"
      onclick={() => (confirming = true)}
      pending={removing.pending}
    >
      {m.settings_slack_uninstall()}
    </Button>
  {/if}

  <ConfirmDialog
    bind:open={confirming}
    title={m.settings_slack_uninstall_title({ name: workspace.teamName })}
    description={m.settings_slack_uninstall_desc()}
    confirm={m.settings_slack_uninstall()}
    onConfirm={uninstall}
  />
</li>
