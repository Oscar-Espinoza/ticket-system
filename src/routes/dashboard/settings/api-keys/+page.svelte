<script lang="ts">
  import { m } from '@/lib/i18n';
  import ApiKeySettings from '@/lib/components/integrations/api-key-settings.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const parts = $derived(
    m.settings_page_api_keys_desc({ url: '\uE000', header: '\uE001' }).split(/[\uE000\uE001]/),
  );
</script>

<PageHeading title={m.settings_page_api_keys()} tab={m.settings_page_api_keys_title()}>
  {parts[0]}<span class="font-mono text-xs">{data.appUrl}/api/v1</span>{parts[1]}<span class="font-mono text-xs">Authorization: Bearer lc_…</span>{parts[2]} <!-- i18n-ignore -->
</PageHeading>
<ApiKeySettings keys={data.keys} />
