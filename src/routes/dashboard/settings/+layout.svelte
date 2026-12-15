<script lang="ts">
  import { workspaceRoleAllows } from '@/lib/workspace-types';
  import { m } from '@/lib/i18n';
  import { ACCOUNT_SETTINGS_NAV } from '@/lib/components/app-shell/routes';
  import SettingsFrame from '@/lib/components/app-shell/settings-frame.svelte';
  import SettingsNav from '@/lib/components/app-shell/settings-nav.svelte';
  import type { LayoutProps } from './$types';

  let { children, data }: LayoutProps = $props();

  const items = ACCOUNT_SETTINGS_NAV.map((item) => ({
    href: `/dashboard/settings/${item.segment}`,
    label: item.label,
  }));
</script>

<h1 class="work-title mb-7">{m.common_settings()}</h1>
<SettingsFrame>
  {#snippet nav()}
    {@const admins = data.workspaces.filter(w => workspaceRoleAllows(w.role, 'admin'))}
    <div class="min-w-0 shrink-0 space-y-5 md:w-48">
    {#if admins.length}
      <SettingsNav label={m.editor_nav_workspaces()} items={admins.map(w => ({ href: `/dashboard/settings/branding/${w.slug}`, label: m.settings_brand_title() + " · " + w.name }))} />
    {/if}
    <SettingsNav label={m.settings_nav_account()} {items} />
    </div>
  {/snippet}
  {@render children()}
</SettingsFrame>
