<script lang="ts">
  import { m } from '@/lib/i18n';
  import PlanningSettingsForm from '@/lib/components/cycles/planning-settings-form.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title={m.settings_page_planning()} description={m.settings_page_planning_desc()} />
<PlanningSettingsForm {...data} />
