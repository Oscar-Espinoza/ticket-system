<script lang="ts">
  import { m } from '@/lib/i18n';
  import SlackAppSettings from '@/lib/components/slack/slack-app-settings.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const parts = $derived(m.settings_page_slack_desc({ ask: '\uE000' }).split('\uE000'));
</script>

<PageHeading title="Slack" tab="Slack · Ticket System"> <!-- i18n-ignore -->
  {parts[0]}<span class="font-mono text-xs">/ask</span>{parts[1]} <!-- i18n-ignore -->
</PageHeading>
<SlackAppSettings {...data} />
