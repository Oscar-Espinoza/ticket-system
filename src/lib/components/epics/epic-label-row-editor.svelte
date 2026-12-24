<!-- One row of the epic-labels dialog. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import CheckIcon from '@lucide/svelte/icons/check';
  import Trash2Icon from '@lucide/svelte/icons/trash-2';
  import { toast } from 'svelte-sonner';

  import { deleteEpicLabel, updateEpicLabel } from '@/lib/actions/epic-labels';
  import { Button } from '@/lib/components/ui/button';
  import { Input } from '@/lib/components/ui/input';
  import { EPIC_LABEL_NAME_MAX, type EpicLabelRow } from '@/lib/epic-model';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import { Draft } from '@/lib/svelte/draft.svelte';
  import ColorButton from './epic-label-color-button.svelte';

  let {
    projectId,
    label,
    uses,
  }: {
    projectId: string;
    label: EpicLabelRow;
    uses: number;
  } = $props();

  const draft = new Draft(() => label.name);
  let confirming = $state(false);
  const request = new ActionRunner();

  async function update(patch: { name?: string; color?: string }) {
    const done = await request.run(() => updateEpicLabel({ projectId, id: label.id, ...patch }));
    if (!done) draft.value = label.name;
  }

  const commitName = () => {
    const next = draft.value.trim();
    if (!next) draft.value = label.name;
    else if (next !== label.name) void update({ name: next });
  };

  async function remove() {
    const done = await request.run(() => deleteEpicLabel({ projectId, id: label.id }));
    if (done) toast.success(m.projects_label_deleted({ name: label.name }));
  }
</script>

<li class="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-accent/40">
  <ColorButton value={label.color} onChange={(color) => void update({ color })} />
  <Input
    aria-label={m.projects_label_rename({ name: label.name })}
    bind:value={draft.value}
    maxlength={EPIC_LABEL_NAME_MAX}
    disabled={request.pending}
    onblur={commitName}
    onkeydown={(e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.currentTarget.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        draft.value = label.name;
      }
    }}
    class="h-7 border-transparent bg-transparent px-1.5 shadow-none hover:border-border dark:bg-transparent"
  />
  <span class="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
    {m.projects_label_epic_count({ count: uses })}
  </span>
  {#if confirming}
    <span class="flex shrink-0 items-center gap-1">
      <Button size="xs" variant="destructive" disabled={request.pending} onclick={remove}>
        <CheckIcon />
        {m.common_delete()}
      </Button>
      <Button size="xs" variant="ghost" onclick={() => (confirming = false)}>{m.common_cancel()}</Button>
    </span>
  {:else}
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={m.projects_label_delete({ name: label.name })}
      class="shrink-0 text-muted-foreground"
      onclick={() => (confirming = true)}
    >
      <Trash2Icon />
    </Button>
  {/if}
</li>
