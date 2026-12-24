<script lang="ts">
  import Access from '@/lib/components/settings/access-link.svelte';
  import { m } from '@/lib/i18n';
  import LabelsSettings from '@/lib/components/settings/labels/labels-settings.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title={m.common_labels()} tab={m.settings_page_labels_title({ name: data.projectName })}>
  {m.settings_page_labels_desc()}{!data.canEdit ? ` ${m.settings_page_labels_guests()}` : ''}
  {#if !data.canEdit}<Access />{/if}
</PageHeading>
<LabelsSettings {...data} />
