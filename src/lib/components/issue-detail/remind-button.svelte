<!-- The "Remind me" button + popover of HeaderRemind. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import AlarmClockIcon from '@lucide/svelte/icons/alarm-clock';
  import XIcon from '@lucide/svelte/icons/x';
  import { toast } from 'svelte-sonner';

  import { cancelIssueReminder, getIssueReminder, setIssueReminder } from '@/lib/actions/notifications';
  import { formatWhen, reminderPresets } from '@/lib/components/inbox/when-options';
  import WhenPicker from '@/lib/components/inbox/when-picker.svelte';
  import PickerPopover from '@/lib/components/issue-pickers/picker-popover.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { cn } from '@/lib/utils';
  import { loadWithPage } from '@/lib/svelte/load-with-page.svelte';

  let { projectId, ticketId }: { projectId: string; ticketId: string } = $props();

  let remindAt = $state<Date | null>(null);
  let open = $state(false);
  let failure = $state<string>();
  let pending = $state(false);

  loadWithPage(() => [projectId, ticketId], ([projectId, ticketId], isCurrent) => {
    failure = undefined;
    getIssueReminder({ projectId, ticketId })
      .then((result) => {
        if (isCurrent() && result.ok) remindAt = result.remindAt ? new Date(result.remindAt) : null;
      })
      .catch(() => {});
  });

  async function set(date: Date) {
    failure = undefined;
    open = false;
    const previous = remindAt;
    remindAt = date;
    pending = true;
    try {
      const result = await setIssueReminder({ projectId, ticketId, remindAt: date.toISOString() }).catch(() => null);
      if (!result?.ok) {
        remindAt = previous;
        failure = result?.error ?? m.issues_remind_set_failed();
        open = true;
        return;
      }
      toast(m.issues_remind_set_for({ when: formatWhen(date) }), {
        description: m.issues_remind_inbox(),
      });
    } finally {
      pending = false;
    }
  }

  async function cancel() {
    failure = undefined;
    open = false;
    const previous = remindAt;
    remindAt = null;
    pending = true;
    try {
      const result = await cancelIssueReminder({ projectId, ticketId }).catch(() => null);
      if (!result?.ok) {
        remindAt = previous;
        failure = result?.error ?? m.issues_remind_cancel_failed();
        open = true;
      }
    } finally {
      pending = false;
    }
  }

  const label = $derived(remindAt ? m.issues_remind_set_for({ when: formatWhen(remindAt) }) : m.issues_remind_me());
</script>

<PickerPopover bind:open align="end" class="w-auto min-w-64">
  {#snippet content()}
    <div class="flex flex-col">
      {#if failure}<p role="alert" class="max-w-64 p-2 text-sm text-destructive">{failure}</p>{/if}
      {#if remindAt}
        <div class="flex items-center gap-2 border-b border-border px-3 py-2 text-sm">
          <AlarmClockIcon class="size-4 shrink-0 text-primary" />
          <span class="min-w-0 flex-1 truncate">{formatWhen(remindAt)}</span>
          <Button variant="ghost" size="xs" onclick={() => void cancel()}>
            <XIcon />
            {m.common_cancel()}
          </Button>
        </div>
      {:else}
        <p class="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
          {m.issues_remind_about()}
        </p>
      {/if}
      <WhenPicker presets={reminderPresets()} onPick={(date: Date) => void set(date)} withTime submitLabel={m.issues_remind_submit()} />
    </div>
  {/snippet}
  {#snippet children({ props })}
    <Button
      {...props}
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      disabled={pending}
      class={cn(remindAt && 'text-primary [&_svg]:text-primary')}
    >
      <AlarmClockIcon />
    </Button>
  {/snippet}
</PickerPopover>
