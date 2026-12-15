<!--
  Searchable list of the viewer's repositories (most recently pushed first).
  Typing a literal "owner/name" offers it too, for repos outside the first 100.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
  import Loader2Icon from '@lucide/svelte/icons/loader-circle';
  import LockIcon from '@lucide/svelte/icons/lock';

  import { listGithubRepos, type GithubRepoOption } from '@/lib/actions/github';
  import { keywordFilter } from '@/lib/components/issue-pickers/picker-utils';
  import { Button } from '@/lib/components/ui/button';
  import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
  } from '@/lib/components/ui/command';
  import { Popover, PopoverContent, PopoverTrigger } from '@/lib/components/ui/popover';

  const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

  let {
    projectId,
    value,
    onChange,
    disabled,
  }: {
    projectId: string;
    value: string | null;
    onChange: (repo: string, admin: boolean) => void;
    disabled?: boolean;
  } = $props();

  let open = $state(false);
  let search = $state('');
  let repos = $state.raw<GithubRepoOption[] | null>(null);
  let error = $state<string | null>(null);

  $effect(() => {
    if (!open || repos || error) return;
    const id = projectId;
    let cancelled = false;
    void listGithubRepos(id).then((result) => {
      if (cancelled) return;
      if (result.ok) repos = result.repos;
      else error = result.error;
    }).catch(() => { if (!cancelled) error = m.settings_github_unreachable(); });
    return () => {
      cancelled = true;
    };
  });

  const literal = $derived(search.trim());
  const offerLiteral = $derived(
    REPO_RE.test(literal) &&
      !repos?.some((repo) => repo.fullName.toLowerCase() === literal.toLowerCase()),
  );

  const pick = (repo: string) => {
    onChange(repo, repos?.find((option) => option.fullName === repo)?.admin ?? true);
    open = false;
  };
</script>

<Popover
  {open}
  onOpenChange={(next) => {
    if (next) error = null; // retry a failed load on reopen
    open = next;
  }}
>
  <PopoverTrigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="outline"
        role="combobox"
        aria-expanded={open}
        {disabled}
        class="w-full max-w-sm justify-between font-normal"
      >
        <span class={value ? 'truncate font-mono text-xs' : 'text-muted-foreground'}>
          {value ?? m.settings_github_select_repo()}
        </span>
        <ChevronsUpDownIcon class="text-muted-foreground" />
      </Button>
    {/snippet}
  </PopoverTrigger>
  <PopoverContent align="start" class="w-(--bits-popover-anchor-width) min-w-72 gap-0 p-0">
    <Command filter={keywordFilter}>
      <CommandInput
        value={search}
        onValueChange={(next) => (search = next)}
        placeholder={m.settings_github_search_repos()}
      />
      <CommandList>
        {#if !repos && !error}
          <div class="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
            <Loader2Icon class="size-4 animate-spin" /> {m.settings_github_loading_repos()}
          </div>
        {/if}
        {#if error}
          <p class="px-3 py-6 text-sm text-destructive">{error} <Button size="sm" variant="outline" onclick={() => error = null}>{m.common_retry()}</Button></p>
        {/if}
        {#if repos}
          <CommandEmpty>
            {m.settings_github_no_repo_match()}
            {#if !search}<a class="underline" href="https://github.com/new" target="_blank" rel="noreferrer">{m.common_repository_new()}</a>{/if}
          </CommandEmpty>
        {/if}
        {#if offerLiteral}
          <CommandGroup>
            <CommandItem
              value="literal:{literal}"
              keywords={[literal]}
              onSelect={() => pick(literal)}
            >
              {m.settings_github_use_literal({ name: literal })}
            </CommandItem>
          </CommandGroup>
        {/if}
        {#if repos && repos.length > 0}
          <CommandGroup heading={m.settings_github_recent()}>
            {#each repos as repo (repo.fullName)}
              <CommandItem
                value={repo.fullName}
                keywords={[repo.fullName]}
                data-checked={repo.fullName === value}
                onSelect={() => pick(repo.fullName)}
              >
                <span class="truncate font-mono text-xs">{repo.fullName}</span>
                {#if repo.private}
                  <LockIcon class="size-3 text-muted-foreground" aria-label={m.settings_github_private()} />
                {/if}
                {#if !repo.admin}
                  <span class="ml-auto text-xs text-muted-foreground">{m.settings_github_no_admin()}</span>
                {/if}
              </CommandItem>
            {/each}
          </CommandGroup>
        {/if}
      </CommandList>
    </Command>
  </PopoverContent>
</Popover>
