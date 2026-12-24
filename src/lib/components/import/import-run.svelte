<!-- Shows a running import, then its result; `children` (the importer's own steps) before and after. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Loader2Icon from '@lucide/svelte/icons/loader-circle';

  import { Progress } from '@/lib/components/ui/progress';
  import { m } from '@/lib/i18n';
  import ImportResult from './import-result.svelte';
  import type { useImportRunner } from './import-runner.svelte';

  let {
    projectId,
    runner,
    onReset,
    children,
  }: {
    projectId: string;
    runner: ReturnType<typeof useImportRunner>;
    onReset: () => void;
    children: Snippet;
  } = $props();
</script>

{#if runner.progress}
  {@const { done, total } = runner.progress}
  <div class="flex flex-col gap-2" aria-live="polite">
    <div class="flex items-center gap-2 text-sm">
      <Loader2Icon class="size-4 animate-spin text-muted-foreground" />
      {m.auth_import_progress({ done, total })}
    </div>
    <Progress value={(done / total) * 100} aria-label={m.auth_import_progress_label()} />
  </div>
{:else if runner.summary}
  <ImportResult
    {projectId}
    summary={runner.summary}
    onReset={() => {
      runner.reset();
      onReset();
    }}
  />
{:else}
  {@render children()}
{/if}
