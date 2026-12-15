<script lang="ts">
  import { m } from '@/lib/i18n';
  import { projectHref } from '@/lib/components/app-shell/routes';
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import Next from './next-step.svelte';

  const data = useProjectData();
</script>

<Next href={projectHref(data.project.id, 'settings/members#roster')} label={m.common_find_admin()} />
