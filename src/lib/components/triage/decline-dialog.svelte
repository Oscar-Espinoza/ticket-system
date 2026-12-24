<!-- Decline a triage issue (optional reason). -->
<script lang="ts">
  import { m } from '@/lib/i18n';

  import { Label } from '@/lib/components/ui/label';
  import { Textarea } from '@/lib/components/ui/textarea';
  import type { IssueRow } from '@/lib/issue-model';
  import { TRIAGE_REASON_MAX } from '@/lib/triage';
  import FormDialog from '@/lib/components/form-dialog.svelte';

  let {
    issue,
    open = $bindable(false),
    onOpenChange,
    pending,
    onDecline,
  }: {
    issue: IssueRow;
    open: boolean;
    onOpenChange?: (open: boolean) => void;
    pending: boolean;
    onDecline: (reason: string) => void;
  } = $props();

  let reason = $state('');

  const setOpen = (next: boolean) => {
    if (!next) reason = '';
    open = next;
    onOpenChange?.(next);
  };
</script>

<FormDialog
  {open}
  onClose={() => setOpen(false)}
  title={m.issues_triage_decline_title({ key: issue.key })}
  description={m.issues_triage_decline_description()}
  submit={m.issues_triage_decline()}
  onSubmit={() => onDecline(reason)}
  {pending}
  destructive
>
  <div class="flex flex-col gap-1.5">
    <Label for="decline-reason">{m.issues_triage_reason()}</Label>
    <!-- svelte-ignore a11y_autofocus -->
    <Textarea
      id="decline-reason"
      bind:value={reason}
      maxlength={TRIAGE_REASON_MAX}
      rows={3}
      placeholder={m.issues_triage_reason_placeholder()}
      autofocus
    />
  </div>
</FormDialog>
