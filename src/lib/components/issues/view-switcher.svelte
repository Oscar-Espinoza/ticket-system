<!-- Layout toggle (List / Board / …). -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { cn } from '@/lib/utils';
  import type { IssueViewDefinition } from './views';

  let {
    views,
    current,
    onChange,
  }: {
    views: IssueViewDefinition[];
    current: string;
    onChange: (id: string) => void;
  } = $props();
</script>

<div role="group" aria-label={m.issues_view()} class="inline-flex h-9 items-center rounded-lg border border-border p-[3px]">
  {#each views.toSorted((a, b) => Number(b.id === 'board') - Number(a.id === 'board')) as view (view.id)}
    {@const selected = view.id === current}
    <button
      type="button"
      aria-pressed={selected}
      onclick={() => onChange(view.id)}
      class={cn(
        'inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold sm:px-3 outline-none transition-colors',
        'focus-visible:ring-2 focus-visible:ring-ring',
        selected ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <view.icon class="size-3.5" aria-hidden="true" />
      <span class="max-sm:sr-only">{view.label}</span>
    </button>
  {/each}
</div>
