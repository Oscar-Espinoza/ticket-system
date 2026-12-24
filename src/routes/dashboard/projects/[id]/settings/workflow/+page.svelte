<script lang="ts">
  import Access from '@/lib/components/settings/access-link.svelte';
  import { m } from '@/lib/i18n';
  import WorkflowSettings from '@/lib/components/settings/workflow/workflow-settings.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title={m.settings_page_workflow()} tab={m.settings_page_workflow_title({ name: data.projectName })}>
  {m.settings_page_workflow_desc()}{!data.canEdit ? ` ${m.settings_page_workflow_admins()}` : ''}
  {#if !data.canEdit}<Access />{/if}
</PageHeading>
<WorkflowSettings {...data} />
