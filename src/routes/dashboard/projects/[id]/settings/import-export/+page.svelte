<script lang="ts">
  import { m } from '@/lib/i18n';
  import ImportExportPanel from '@/lib/components/import/import-export-panel.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title={m.settings_page_import_export()} description={m.settings_page_import_export_desc()} />
<ImportExportPanel projectId={data.projectId} canImport={data.canImport} />
