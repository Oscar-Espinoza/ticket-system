<script lang="ts">
  import { m } from '@/lib/i18n';
  import AppearanceForm from '@/lib/components/settings/appearance-form.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
</script>

<PageHeading
  title={m.settings_page_appearance()}
  tab={m.settings_page_appearance_title()}
  description={m.settings_page_appearance_desc()}
/>
<AppearanceForm />
