<script lang="ts">
  import { m } from '@/lib/i18n';
  import DeveloperSettings from '@/lib/components/developer/developer-settings.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title="GitLab, Bitbucket & Sentry" description={m.settings_page_developer_desc()} /> <!-- i18n-ignore -->
<DeveloperSettings {...data} />
