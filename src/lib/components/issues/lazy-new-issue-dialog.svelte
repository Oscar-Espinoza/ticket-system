<!--
  Lazy host for NewIssueDialog: registers with new-issue-bus so `c`, drafts and
  templates keep working, while deferring the dialog bundle until first open.
  Once loaded, NewIssueDialog stays mounted so in-progress drafts survive close.
-->
<script lang="ts">
  import { untrack, type Component } from 'svelte';

  import {
    registerNewIssueHost,
    requestNewIssue,
    type NewIssueSeed,
  } from '@/lib/components/productivity/new-issue-bus.svelte';
  import { useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import type { IssuePatch } from '@/lib/issue-model';
  import type { IssueMutations } from './use-issue-mutations.svelte';

  let {
    open,
    onOpenChange,
    defaults,
    onCreate,
    fallback = false,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    defaults?: IssuePatch;
    onCreate: IssueMutations['create'];
    fallback?: boolean;
  } = $props();

  const canWrite = useProjectPermission('write');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let DialogComp = $state.raw<Component<any> | null>(null);
  let loading = false;
  let pendingSeed = $state.raw<NewIssueSeed | undefined>(undefined);
  let hasPendingRequest = $state(false);

  function ensureLoaded() {
    if (DialogComp || loading) return;
    loading = true;
    void import('./new-issue-dialog.svelte').then((mod) => {
      DialogComp = mod.default;
      loading = false;
    });
  }

  $effect(() => {
    if (open) ensureLoaded();
  });

  // Register as a lightweight stand-in until NewIssueDialog itself mounts.
  $effect(() => {
    if (!canWrite.current || DialogComp) return;
    const isFallback = fallback;
    return untrack(() =>
      registerNewIssueHost({
        fallback: isFallback,
        open: (seed) => {
          pendingSeed = seed;
          hasPendingRequest = true;
          ensureLoaded();
        },
      }),
    );
  });

  // Replay any bus request that arrived while the dialog chunk was loading.
  $effect(() => {
    if (!DialogComp || !hasPendingRequest) return;
    const seed = pendingSeed;
    pendingSeed = undefined;
    hasPendingRequest = false;
    queueMicrotask(() => requestNewIssue(seed));
  });
</script>

{#if DialogComp}
  <DialogComp {open} {onOpenChange} {defaults} {onCreate} {fallback} />
{/if}
