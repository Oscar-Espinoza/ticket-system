<!-- The viewer's own link to one Slack workspace: DM toggle, unlink. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { setSlackDmNotify, unlinkSlack } from '@/lib/actions/settings-slack';
  import { Button } from '@/lib/components/ui/button';
  import { Label } from '@/lib/components/ui/label';
  import { Switch } from '@/lib/components/ui/switch';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import type { SlackWorkspace } from './slack-types';

  let { workspace }: { workspace: SlackWorkspace } = $props();

  // svelte-ignore state_referenced_locally
  let notify = $state(workspace.link?.notify ?? true);
  const request = new ActionRunner();
  const switchId = $derived(`slack-dm-${workspace.teamId}`);

  async function toggle(next: boolean) {
    notify = next;
    const done = await request.run(() => setSlackDmNotify({ teamId: workspace.teamId, notify: next }));
    if (!done) notify = !next;
  }

  async function unlink() {
    const done = await request.run(() => unlinkSlack({ teamId: workspace.teamId }));
    if (done) toast.success(m.settings_slack_unlinked_toast({ name: workspace.teamName }));
  }
</script>

<li class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
  <p class="min-w-0 flex-1 truncate text-sm font-medium">{workspace.teamName}</p>
  <div class="flex items-center gap-2">
    <Switch id={switchId} size="sm" bind:checked={() => notify, (next) => toggle(next)} disabled={request.pending} />
    <Label for={switchId} class="font-normal">{m.settings_slack_dm_notify()}</Label>
  </div>
  <Button size="sm" variant="ghost" class="text-muted-foreground" onclick={unlink} disabled={request.pending}>
    {m.settings_slack_unlink()}
  </Button>
</li>
