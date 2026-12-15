<script lang="ts">
  import { m } from '@/lib/i18n';
  import type { IssueRow } from '@/lib/issue-model';
  import GitMerge from '@lucide/svelte/icons/git-merge';
  import GitPullRequest from '@lucide/svelte/icons/git-pull-request';
  import GitPullRequestClosed from '@lucide/svelte/icons/git-pull-request-closed';
  import GitPullRequestDraft from '@lucide/svelte/icons/git-pull-request-draft';

  let { pr }: { pr: NonNullable<IssueRow['latestPr']> } = $props();
</script>

<span class="inline-flex items-center gap-1 font-semibold" style:color={pr.state === 'merged' ? 'var(--iris)' : pr.state === 'closed' ? 'var(--red)' : pr.draft ? 'var(--muted-foreground)' : 'var(--green)'}>
  {#if pr.state === 'merged'}<GitMerge aria-label={m.shared_pr_merged()} size={14} />
  {:else if pr.state === 'closed'}<GitPullRequestClosed aria-label={m.shared_pr_closed()} size={14} />
  {:else if pr.draft}<GitPullRequestDraft aria-label={m.shared_pr_draft()} size={14} />
  {:else}<GitPullRequest aria-label={m.shared_pr_open()} size={14} />{/if}
  #{pr.number}
</span>
