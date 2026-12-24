<!-- Accept form inside AcceptDialog. -->
<script lang="ts">
  import Access from '@/lib/components/settings/access-link.svelte';
  import Next from '@/lib/components/settings/next-step.svelte';
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';

  import { useProjectData, useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/lib/components/ui/dialog';
  import { Label } from '@/lib/components/ui/label';
  import { Avatar, PriorityIcon, StateIcon } from '@/lib/components/ui-icons';
  import { PRIORITY_LABEL, PRIORITY_ORDER, type IssueRow, type Priority } from '@/lib/issue-model';
  import { acceptStates } from '@/lib/triage';
  import { defaultNewIssueState } from '@/lib/workflow';
  import type { AcceptChoice } from './accept-dialog.svelte';

  let {
    issue,
    pending,
    onAccept,
    onCancel,
  }: {
    issue: IssueRow;
    pending: boolean;
    onAccept: (choice: AcceptChoice) => void;
    onCancel: () => void;
  } = $props();

  const data = useProjectData();
  const admin = useProjectPermission('admin');
  const options = $derived(acceptStates(data.states));
  // useState(...): seeded once per open (the dialog remounts the form).
  let stateId = $state(
    untrack(() => defaultNewIssueState(data.states)?.id ?? acceptStates(data.states)[0]?.id ?? ''),
  );
  let priority = $state<Priority>(untrack(() => issue.priority));
  let assigneeId = $state(untrack(() => issue.assignee?.id ?? null));

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!stateId) return;
    onAccept({ stateId, priority, assigneeId });
  }
</script>

<form class="flex flex-col gap-4" onsubmit={submit}>
  <DialogHeader>
    <DialogTitle>{m.issues_triage_accept_title({ key: issue.key })}</DialogTitle>
    <DialogDescription class="truncate">{issue.title}</DialogDescription>
  </DialogHeader>
  <div class="grid grid-cols-[5rem_1fr] items-center gap-x-3 gap-y-3">
    <Label for="accept-state" class="text-xs text-muted-foreground">{m.common_status()}</Label>
    <SelectMenu
      id="accept-state"
      class="w-full"
      options={options.map((state) => ({ value: state.id, label: state.name, state }))}
      bind:value={stateId}
      placeholder={m.issues_triage_pick_status()}
    >
      {#snippet option({ label, state })}<StateIcon {state} size={14} />{label}{/snippet}
    </SelectMenu>
    <Label for="accept-priority" class="text-xs text-muted-foreground">{m.common_priority()}</Label>
    <SelectMenu
      id="accept-priority"
      class="w-full"
      options={PRIORITY_ORDER.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))}
      bind:value={priority}
    >
      {#snippet option({ value, label })}<PriorityIcon priority={value} size={14} />{label}{/snippet}
    </SelectMenu>
    <Label for="accept-assignee" class="text-xs text-muted-foreground">{m.common_assignee()}</Label>
    <SelectMenu
      id="accept-assignee"
      class="w-full"
      options={[
        { value: null, label: m.issues_unassigned(), member: undefined },
        ...data.members.map((member) => ({ value: member.id, label: member.name, member })),
      ]}
      bind:value={assigneeId}
    >
      {#snippet option({ label, member })}
        {#if member}<Avatar name={member.name} src={member.image} size={20} />{/if}
        {label}
      {/snippet}
    </SelectMenu>
  </div>
  {#if options.length === 0}
    <p class="text-sm text-destructive">
      {m.issues_triage_no_states()}
      {#if admin.current}
        <Next href="/dashboard/projects/{data.project.id}/settings/workflow" label={m.common_go_workflow()} />
      {:else}
        {m.common_ask_admin()} <Access />
      {/if}
    </p>
  {/if}
  <DialogFooter>
    <Button type="button" variant="outline" onclick={onCancel}>{m.common_cancel()}</Button>
    <!-- svelte-ignore a11y_autofocus -->
    <Button type="submit" {pending} disabled={!stateId} autofocus>
      {m.issues_triage_accept()}
    </Button>
  </DialogFooter>
</form>
