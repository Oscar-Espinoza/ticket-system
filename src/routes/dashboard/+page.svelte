<script lang="ts">
  import { m } from '@/lib/i18n';
  import CheckCircleIcon from '@lucide/svelte/icons/circle-check-big';
  import GithubMark from '@/lib/components/github/github-mark.svelte';
  import { Button } from '@/lib/components/ui/button';

  import DashboardGreeting from '@/lib/components/dashboard-greeting.svelte';
  import ProjectList from '@/lib/components/project-list.svelte';
  import { LabelChip } from '@/lib/components/ui-icons';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>{m.projects_page_title_projects()}</title>
</svelte:head>

<DashboardGreeting name={data.name} />

<div class="mt-4">
  {#if data.githubConnected}
    <LabelChip color="primary" dot={false}>
      <CheckCircleIcon class="size-3 text-primary" />
      {m.projects_github_connected()}
    </LabelChip>
  {:else}
    <Button href="/dashboard/settings/github" variant="outline" size="sm">
      <GithubMark class="size-4" /> {m.settings_github_connect()}
    </Button>
  {/if}
</div>

<ProjectList projects={data.projects} />
