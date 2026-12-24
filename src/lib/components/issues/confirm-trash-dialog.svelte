<!--
  Confirm before moving one or many issues to the trash (restorable). Open
  while `issues` is non-empty.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import type { IssueRow } from '@/lib/issue-model';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';

  let {
    issues,
    onOpenChange,
    onConfirm,
  }: {
    /** Open while non-empty. */
    issues: IssueRow[];
    onOpenChange: (open: boolean) => void;
    onConfirm: () => void;
  } = $props();

  const one = $derived(issues.length === 1 ? issues[0] : null);
</script>

<ConfirmDialog
  bind:open={() => issues.length > 0, onOpenChange}
  title={one
    ? m.issues_trash_confirm_one({ key: one.key })
    : m.issues_trash_confirm_many({ count: issues.length })}
  description={one ? m.issues_trash_restore_one({ title: one.title }) : m.issues_trash_restore_many()}
  confirm={m.issues_move_to_trash()}
  {onConfirm}
/>
