<!-- Empty state for a planning feature that is turned off in project settings. -->
<script lang="ts">
  import { adminAction } from '@/lib/components/settings/access-actions.svelte';
  import { m } from '@/lib/i18n';
  import type { Snippet } from 'svelte';

  import { projectHref } from '@/lib/components/app-shell/routes';
  import { Button } from '@/lib/components/ui/button';
  import { EmptyState } from '@/lib/components/ui-icons';

  let {
    projectId,
    feature,
    icon,
    title,
    description,
    canEnable,
  }: {
    projectId: string;
    feature: 'cycles' | 'triage';
    icon: Snippet;
    title: string;
    description: string;
    /** Admins get the settings link; everyone else is told who can. */
    canEnable: boolean;
  } = $props();
</script>

{#snippet enableAction()}
  <Button size="sm" variant="outline" href={projectHref(projectId, `settings/planning#${feature}-enabled`)}>
    {m.projects_cycle_enable_in_settings()}
  </Button>
{/snippet}

<EmptyState
  {icon}
  {title}
  description={canEnable ? description : m.projects_cycle_ask_admin({ description })}
  action={canEnable ? enableAction : adminAction}
/>
