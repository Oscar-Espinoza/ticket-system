<script lang="ts">
  import { m } from '@/lib/i18n';
  import SlaSettingsForm from '@/lib/components/sla/sla-settings-form.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title={m.settings_page_sla()} description={m.settings_page_sla_desc()} />
<SlaSettingsForm {...data} />
