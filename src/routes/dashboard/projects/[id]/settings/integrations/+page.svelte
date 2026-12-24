<!-- Slack + outgoing webhooks (B11). Admin only. -->
<script lang="ts">
  import Access from '@/lib/components/settings/access-link.svelte';
  import { m } from '@/lib/i18n';
  import SlackSettings from '@/lib/components/integrations/slack-settings.svelte';
  import WebhookSettings from '@/lib/components/integrations/webhook-settings.svelte';
  import { Separator } from '@/lib/components/ui/separator';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading
  title={m.settings_page_integrations()}
  description={m.settings_page_integrations_desc({ name: data.projectName })}
/>

{#if !data.isAdmin}
  <p
    class="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
  >
    {m.settings_page_integrations_admin()} <Access />
  </p>
{:else}
  <SlackSettings
    projectId={data.projectId}
    url={data.slack?.url ?? ''}
    events={data.slack?.events ?? []}
  />
  <Separator class="my-10" />
  <WebhookSettings projectId={data.projectId} webhooks={data.hooks} />
{/if}
