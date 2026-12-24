<script lang="ts">
  import { m } from '@/lib/i18n';
  import GithubSettings from '@/lib/components/github/github-settings.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title="GitHub" description={m.settings_page_github_desc()} /> <!-- i18n-ignore -->
<GithubSettings {...data} />
