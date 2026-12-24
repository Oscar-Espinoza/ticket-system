<script lang="ts">
  import { m } from '@/lib/i18n';
  import AuthorizedApps from '@/lib/components/oauth/authorized-apps.svelte';
  import ConnectAiAssistant from '@/lib/components/oauth/connect-ai-assistant.svelte';
  import OAuthAppSettings from '@/lib/components/oauth/oauth-app-settings.svelte';
  import { Separator } from '@/lib/components/ui/separator';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const parts = $derived(m.settings_page_oauth_apps_desc({ url: '\uE000' }).split('\uE000'));
</script>

<PageHeading title={m.settings_page_oauth_apps()} tab={m.settings_page_oauth_apps_title()}>
  {parts[0]}<span class="font-mono text-xs">{data.origin}/api/auth/oauth2/authorize</span>{parts[1]} <!-- i18n-ignore -->
</PageHeading>
<ConnectAiAssistant mcpUrl={data.mcpUrl} />
<Separator class="my-10" />
<OAuthAppSettings origin={data.origin} apps={data.apps} />
<Separator class="my-10" />
<AuthorizedApps apps={data.consents} />
