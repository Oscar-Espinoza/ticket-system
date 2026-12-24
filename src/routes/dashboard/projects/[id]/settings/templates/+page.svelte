<script lang="ts">
  import { m } from '@/lib/i18n';
  import TemplateSettings from '@/lib/components/productivity/template-settings.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title={m.settings_page_templates()} description={m.settings_page_templates_desc()} />
<TemplateSettings {...data} />
