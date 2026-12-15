<!--
  Issue header git menu — copy git branch name (⌘⇧.), create
  the branch on the connected GitHub repository with the viewer's own token,
  and open the branch on whichever code host the project uses (GitHub, GitLab
  or Bitbucket).
-->
<script module lang="ts">
  import { m } from '@/lib/i18n';
  const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
</script>

<script lang="ts">
  import CopyIcon from '@lucide/svelte/icons/copy';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import GitBranchIcon from '@lucide/svelte/icons/git-branch';
  import GitBranchPlusIcon from '@lucide/svelte/icons/git-branch-plus';
  import Loader2Icon from '@lucide/svelte/icons/loader-circle';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { createBranch, saveBranchName } from '@/lib/actions/github';
  import VcsMark from '@/lib/components/developer/vcs-mark.svelte';
  import { useVcsConnections } from '@/lib/components/developer/use-vcs-connections.svelte';
  import { useGithubViewer } from '@/lib/components/github/use-github-viewer.svelte';
  import type { IssueMutations } from '@/lib/components/issues/use-issue-mutations.svelte';
  import { useProjectData, useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/lib/components/ui/dialog';
  import { Button } from '@/lib/components/ui/button';
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
  } from '@/lib/components/ui/dropdown-menu';
  import { issuePath } from '@/lib/issue-links';
  import { goto } from '$app/navigation';
  import { branchSetup } from '@/lib/components/github/branch-setup';
  import { projectHref } from '@/lib/components/app-shell/routes';
  import { branchNameFor, branchPrefix } from '@/lib/github/branch';
  import { registerHotkeys } from '@/lib/svelte/hotkeys.svelte';
  import type { IssueRow } from '@/lib/issue-model';
  import { registerPaletteCommands } from '@/lib/svelte/palette-commands.svelte';
  import { branchUrl, VCS_PROVIDER_LABEL } from '@/lib/vcs/providers';

  let { issue }: { issue: IssueRow; mutations: IssueMutations } = $props();

  const data = useProjectData();
  const canWritePermission = useProjectPermission('write');
  const admin = useProjectPermission('admin');
  const canWrite = $derived(canWritePermission.current);
  const githubViewer = useGithubViewer(() => data.project.id);
  const vcsConnections = useVcsConnections(() => data.project.id);
  let manualCopy = $state<string>();
  let creating = $state(false);

  const github = $derived(githubViewer.current);
  const repo = $derived(github?.repo ?? data.project.githubRepo);
  // GitHub when connected, else the first other code host; branch creation
  // stays GitHub-only and hides when the project lives elsewhere.
  const host = $derived(
    repo
      ? { provider: 'github' as const, webUrl: `https://github.com/${repo}` }
      : (vcsConnections.current?.find((c) => c.provider !== 'github') ?? null),
  );
  const offersCreate = $derived(!host || host.provider === 'github');
  const branch = $derived(
    issue.githubBranch ?? branchNameFor(branchPrefix(github?.login, data.viewer.name), issue.key, issue.title),
  );

  const recovery = $derived(branchSetup({
    projectId: data.project.id,
    canWrite,
    admin: admin.current,
    hasRepository: !!repo,
    connected: github?.connected,
  }));

  async function copy() {
    const name = branch;
    const id = issue.id;
    const href = issuePath(issue.projectId, issue.key);
    const projectId = data.project.id;
    const save = !issue.githubBranch && canWrite;
    try {
      await navigator.clipboard.writeText(name);
      manualCopy = undefined;
      toast.success(m.issues_github_branch_copied(), { description: name });
    } catch {
      // Manual copying uses the same name, so persist it on the normal path below.
      manualCopy = name;
    }
    if (save) {
      const result = await saveBranchName({ projectId, ticketId: id, name }).catch(() => null);
      if (!result?.ok) toast.error(result?.error ?? m.common_gh_branch_saved_failed(), {
        action: { label: m.common_issue_review(), onClick: () => void goto(href) },
      });
    }
  }

  async function create() {
    if (recovery) {
      await goto(recovery.href);
      return;
    }
    if (creating) return;
    creating = true;
    const href = projectHref(data.project.id, 'settings/github');
    const action = { label: m.common_gh_settings(), onClick: () => void goto(href) };
    try {
      const result = await createBranch({ projectId: data.project.id, ticketId: issue.id });
      if (!result.ok) {
        toast.error(result.error, { action });
        return;
      }
      toast.success(result.existed ? m.issues_github_branch_exists() : m.issues_github_branch_created(), {
        description: result.branch,
        action: { label: m.common_open(), onClick: () => window.open(result.url, '_blank', 'noopener') },
      });
    } catch {
      toast.error(m.issues_mut_save_failed(), { action });
    } finally {
      creating = false;
    }
  }

  function keepOpenAndCreate(event: Event) {
    event.preventDefault(); // keep the menu's spinner visible until done
    void create();
  }

  // Re-registered when the issue or the create option changes; handlers always run the latest copy/create.
  $effect(() => {
    void issue.id;
    const withCreate = offersCreate;
    const label = recovery?.label ?? m.issues_github_create_branch();
    return untrack(() => {
      // Shift hotkeys also match the physical key, so ⌘⇧. works where Shift turns "." into ">".
      const unregisterKeys = registerHotkeys([
        { key: '.', mod: true, shift: true, scope: m.common_issue(), description: m.issues_github_copy_branch(), handler: () => copy() },
      ]);
      const unregisterCommands = registerPaletteCommands([
        { id: 'github.copy-branch', label: m.issues_github_copy_branch(), section: m.common_issue(), keywords: ['git', 'branch'], run: () => copy() },
        ...(withCreate
          ? [{ id: 'github.create-branch', label, section: m.common_issue(), keywords: ['git', 'branch', 'github'], run: () => void create() }]
          : []),
      ]);
      return () => {
        unregisterKeys();
        unregisterCommands();
      };
    });
  });
</script>

{#snippet createItem()}
  <DropdownMenuItem
    disabled={creating}
    onSelect={keepOpenAndCreate}
  >
    {#if creating}<Loader2Icon class="animate-spin" />{:else}<GitBranchPlusIcon />{/if}
    {m.issues_github_create_branch()}
  </DropdownMenuItem>
{/snippet}

<DropdownMenu>
  <DropdownMenuTrigger>
    {#snippet child({ props })}
      <Button {...props} variant="ghost" size="icon-sm" aria-label={m.issues_github_git_branch()}>
        <GitBranchIcon />
      </Button>
    {/snippet}
  </DropdownMenuTrigger>
  <DropdownMenuContent align="end" class="w-64">
    <DropdownMenuLabel class="flex items-center gap-1.5 font-mono text-xs font-normal text-muted-foreground">
      <VcsMark provider={host?.provider ?? 'github'} class="size-3.5 shrink-0" />
      <span class="truncate" title={branch}>
        {branch}
      </span>
    </DropdownMenuLabel>
    <DropdownMenuSeparator />
    <DropdownMenuItem onSelect={copy}>
      <CopyIcon />
      {m.issues_github_copy_branch()}
      <DropdownMenuShortcut>{isMac() ? '⌘⇧.' : 'Ctrl+Shift+.'}</DropdownMenuShortcut>
    </DropdownMenuItem>
    {#if offersCreate}
      {#if recovery}
        {@const step = recovery}
        {#if step.reason}<DropdownMenuLabel class="whitespace-normal text-xs font-normal text-muted-foreground">{step.reason}</DropdownMenuLabel>{/if}
        <DropdownMenuItem>
          {#snippet child({ props })}
            <a {...props} href={step.href}><GitBranchPlusIcon /> {step.label}</a>
          {/snippet}
        </DropdownMenuItem>
      {:else}
        {@render createItem()}
      {/if}
    {/if}
    {#if issue.githubBranch && host}
      <DropdownMenuItem>
        {#snippet child({ props })}
          <a {...props} href={branchUrl(host.provider, host.webUrl, issue.githubBranch!)} target="_blank" rel="noreferrer">
            <ExternalLinkIcon />
            {m.issues_github_open_branch({ provider: VCS_PROVIDER_LABEL[host.provider] })}
          </a>
        {/snippet}
      </DropdownMenuItem>
    {/if}
  </DropdownMenuContent>
</DropdownMenu>

<Dialog open={!!manualCopy} onOpenChange={(open) => { if (!open) manualCopy = undefined; }}>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>{m.issues_github_copy_branch()}</DialogTitle>
      <DialogDescription>{m.issues_github_copy_failed()}</DialogDescription>
    </DialogHeader>
    <input
      class="w-full rounded-md border bg-muted p-2 font-mono text-xs"
      aria-label={m.issues_github_git_branch()}
      readonly
      value={manualCopy ?? ''}
      onfocus={(event) => event.currentTarget.select()}
      onclick={(event) => event.currentTarget.select()}
    />
  </DialogContent>
</Dialog>
