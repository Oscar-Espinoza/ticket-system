<!-- Column header: glyph, name, count, "+". -->
<script lang="ts">
  import PlusIcon from '@lucide/svelte/icons/plus';

  import GroupIcon from '@/lib/components/issues/group-icon.svelte';
  import type { IssueViewProps } from '@/lib/components/issues/views';
  import { useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import { Button } from '@/lib/components/ui/button';
  import type { IssueGroup } from '@/lib/issue-grouping';


  let { group, onCreate, visibleOnPhone }: { visibleOnPhone: boolean; group: IssueGroup; onCreate: IssueViewProps['onCreate'] } = $props();

  const canWrite = useProjectPermission('write');
</script>

<header data-phone-hidden={!visibleOnPhone || undefined} class="flex h-[62px] shrink-0 items-center gap-2.5 px-1 text-base font-semibold" style="width:var(--column-width, 272px)">
  <GroupIcon {group} />
  <h2 id={`column-${group.id}`} class="truncate text-foreground">
    {group.label}
  </h2>
  <span class="text-sm font-normal tabular-nums text-muted-foreground">{group.issues.length}</span>
  {#if canWrite.current}
    <Button
      variant="ghost"
      size="icon-xs"
      class="ml-auto"
      aria-label={`New ${group.label} issue`}
      onclick={() => onCreate(group.patch)}
    >
      <PlusIcon />
    </Button>
  {/if}
</header>
