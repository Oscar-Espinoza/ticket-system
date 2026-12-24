<script lang="ts">
  import { m } from '@/lib/i18n';
  import ProjectGeneralForm from '@/lib/components/settings/project-general-form.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading
  title={m.settings_page_general()}
  tab={m.settings_page_general_title({ name: data.projectName })}
  description={m.settings_page_general_desc()}
/>
<ProjectGeneralForm {...data} />
