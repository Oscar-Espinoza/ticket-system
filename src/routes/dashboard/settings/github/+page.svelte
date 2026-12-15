<script lang="ts">
  import GithubAccountSection from '@/lib/components/github/github-account-section.svelte';
  import { projectHref } from '@/lib/components/app-shell/routes';
  import Next from '@/lib/components/settings/next-step.svelte';
  import { m } from '@/lib/i18n';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.settings_github_account_title()}</title></svelte:head>

<GithubAccountSection account={data.account} oauthConfigured={data.oauthConfigured} linkError={data.linkError} />
{#if data.account.status === 'connected' && data.account.hasRequiredScopes}
  <section class="mt-8 flex flex-col items-start border-t pt-6">
    <h2 class="mb-2 font-medium">{m.settings_github_connect_repo()}</h2>
    {#each data.shellIdentity.projects as project (project.id)}
      <Next href={projectHref(project.id, 'settings/github#github-repo')} label={project.name} />
    {:else}
      <Next href="/dashboard" label={m.editor_nav_projects()} />
    {/each}
  </section>
{/if}
