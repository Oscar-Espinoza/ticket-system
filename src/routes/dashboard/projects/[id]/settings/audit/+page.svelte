<!--
  Project settings › Audit log: every recorded event for this team (issue and
  comment activity, member / role / settings changes) plus its workspace's
  security events. Owners and admins only.
-->
<script lang="ts">
  import Access from '@/lib/components/settings/access-link.svelte';
  import { m } from '@/lib/i18n';
  import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';

  import AuditLogView from '@/lib/components/audit/audit-log-view.svelte';
  import { EmptyState } from '@/lib/components/ui-icons';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading
  title={m.settings_page_audit_log()}
  tab={m.settings_page_audit_title({ name: data.projectName })}
  description={m.settings_page_audit_desc({ name: data.projectName })}
/>
{#if data.audit}
  <AuditLogView data={data.audit} />
{:else}
  <EmptyState
    title={m.settings_page_admins_only()}
    description={m.settings_page_audit_admins_hint()}
  >
    {#snippet icon()}<ShieldCheckIcon />{/snippet}
    {#snippet action()}<Access />{/snippet}
  </EmptyState>
{/if}
