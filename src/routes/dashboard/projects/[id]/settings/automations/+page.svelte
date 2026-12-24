<script lang="ts">
  import { m } from '@/lib/i18n';
  import AutomationSettingsForm from '@/lib/components/cycles/automation-settings-form.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title={m.settings_page_automations()} description={m.settings_page_automations_desc()} />
<AutomationSettingsForm {...data} />
