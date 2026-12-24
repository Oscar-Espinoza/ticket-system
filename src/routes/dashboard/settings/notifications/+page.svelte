<script lang="ts">
  import { m } from '@/lib/i18n';
  import NotificationPrefsForm from '@/lib/components/inbox/notification-prefs-form.svelte';
  import PushSettings from '@/lib/components/pwa/push-settings.svelte';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading
  title={m.settings_page_notifications()}
  tab={m.settings_page_notifications_title()}
  description={m.settings_page_notifications_desc()}
/>
<NotificationPrefsForm
  email={data.email}
  mailAvailable={data.mailAvailable}
  emailEnabled={data.emailEnabled}
  digest={data.digest}
  prefs={data.prefs}
>
  {#snippet pushSection()}
    <PushSettings
      configured={data.push.configured}
      publicKey={data.push.publicKey}
      enabled={data.push.enabled}
      devices={data.push.devices}
    />
  {/snippet}
</NotificationPrefsForm>
