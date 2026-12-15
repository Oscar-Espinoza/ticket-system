<script lang="ts">
  import Next from '@/lib/components/settings/next-step.svelte';
  import Setup from '@/lib/components/settings/server-setup.svelte';
  import { m } from '@/lib/i18n';
  import { page } from '$app/state';
  import CheckIcon from '@lucide/svelte/icons/check';
  import Loader2Icon from '@lucide/svelte/icons/loader-circle';

  import { Avatar } from '@/lib/components/ui-icons';
  import { Button } from '@/lib/components/ui/button';
  import Callout from '@/lib/components/settings/callout.svelte';
  import SectionHeading from '@/lib/components/settings/section-heading.svelte';
  import { REQUIRED_SCOPES } from '@/lib/github/scopes';
  import { authClient } from '@/lib/svelte/auth-client';
  import GithubMark from './github-mark.svelte';
  import type { GithubAccountProp } from './github-types';

  let {
    account,
    linkError,
    oauthConfigured,
  }: { account: GithubAccountProp; linkError: string | null; oauthConfigured: boolean } = $props();

  let failed = $state(false);
  let pending = $state(false);

  const link = async () => {
    failed = false;
    pending = true;
    const pathname = page.url.pathname;
    // Redirects to GitHub; the callback updates this user's GitHub account row
    // (or creates it) with the extra scopes, then returns here.
    try {
      const { error } = await authClient.linkSocial({
        provider: 'github',
        scopes: [...REQUIRED_SCOPES],
        callbackURL: pathname,
        errorCallbackURL: pathname,
      });
      if (error) throw new Error(error.message);
    } catch {
      pending = false;
      failed = true;
    }
  };
</script>

{#snippet linkButton(label: string, variant: 'default' | 'outline' = 'default')}
  <Button {variant} onclick={link} disabled={pending}>
    {#if pending}<Loader2Icon class="animate-spin" />{:else}<GithubMark class="size-4" />{/if}
    {label}
  </Button>
{/snippet}

<section id="github-account" aria-label={m.settings_github_account_title()} class="flex scroll-mt-5 flex-col gap-4">
  <SectionHeading
    title={m.settings_github_account_title()}
    description={m.settings_github_account_desc({ scopes: REQUIRED_SCOPES.join(', ') })}
  />
  {#if failed}
    <Callout tone="error">{m.settings_github_connect_failed()}</Callout>
  {:else if linkError}
    <Callout tone="error">
      {linkError}
      {#if page.url.searchParams.get('error') === 'unable_to_link_account'}
        <Next href="https://github.com/settings/emails" label={m.common_gh_emails()} />
      {/if}
    </Callout>
  {/if}
  {#if !oauthConfigured && (account.status !== 'connected' || !account.hasRequiredScopes)}
    <Callout tone="warning">
      {m.settings_github_not_set_up()}
    </Callout>
    <Setup topic="github" />
  {:else if account.status === 'none'}
    <div>{@render linkButton(m.settings_github_connect())}</div>
  {/if}
  {#if account.status === 'invalid'}
    <Callout tone="warning">{m.settings_github_auth_expired()}</Callout>
    {#if oauthConfigured}<div>{@render linkButton(m.settings_github_reconnect())}</div>{/if}
  {/if}
  {#if account.status === 'error'}
    <Callout tone="warning">{m.settings_github_unreachable()} <Button size="sm" variant="outline" onclick={() => location.reload()}>{m.common_retry()}</Button></Callout>
  {/if}
  {#if account.status === 'connected'}
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-3">
        <Avatar name={account.login} src={account.avatarUrl} />
        <a
          href="https://github.com/{account.login}"
          target="_blank"
          rel="noreferrer"
          class="text-sm font-medium hover:underline"
        >
          @{account.login}
        </a>
        <div class="flex flex-wrap gap-1">
          {#each account.scopes as scope (scope)}
            <span
              class="rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
            >
              {scope}
            </span>
          {/each}
        </div>
      </div>
      {#if account.hasRequiredScopes}
        <p class="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CheckIcon class="size-3.5 text-emerald-500" aria-hidden="true" />
          {m.settings_github_access_granted()}
        </p>
      {:else}
        <p class="text-sm text-muted-foreground">
          {m.settings_github_grant_hint()}
        </p>
        {#if oauthConfigured}<div>{@render linkButton(m.settings_github_grant())}</div>{/if}
      {/if}
    </div>
  {/if}
</section>
