<script lang="ts">
  import { m } from '@/lib/i18n';
  import RecurringSettings from '@/lib/components/recurring/recurring-settings.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading title={m.settings_page_recurring()} description={m.settings_page_recurring_desc()} />
<RecurringSettings {...data} />
