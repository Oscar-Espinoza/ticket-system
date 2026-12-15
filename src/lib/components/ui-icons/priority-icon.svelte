<script module lang="ts">
  import type { SVGAttributes } from 'svelte/elements';

  import type { Priority } from '@/lib/issue-model';

  export type { Priority };

  type GlyphProps = Omit<SVGAttributes<SVGSVGElement>, 'size' | 'children'>;

  export interface PriorityIconProps extends GlyphProps {
    priority: Priority;
    /** 14 or 16 px (matches StatusIcon). */
    size?: 14 | 16;
  }
</script>

<script lang="ts">
  import { m } from '@/lib/i18n';
  import { cn } from '@/lib/utils';
  import { PRIORITY_LABEL } from '@/lib/issue-model';

  const PRIORITY_CLASS: Record<Priority, string> = {
    none: 'text-muted-foreground',
    low: 'text-status-in-review',
    medium: 'text-muted-foreground',
    high: 'text-status-in-progress',
    urgent: 'text-destructive',
  };

  let { priority, size = 16, class: className, ...rest }: PriorityIconProps = $props();

</script>

<svg data-slot="priority-icon" data-priority={priority} width={size} height={size}
  viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"
  stroke-linejoin="round" role="img" aria-label={m.issues_chip_priority_aria({ value: PRIORITY_LABEL[priority] })}
  class={cn('shrink-0', PRIORITY_CLASS[priority], className)} {...rest}>
  {#if priority === 'high'}<path d="M3.5 8 8 3.5 12.5 8M3.5 12.5 8 8l4.5 4.5" />
  {:else if priority === 'medium'}<path d="M4 6h8M4 10h8" />
  {:else if priority === 'low'}<path d="m3.5 6 4.5 4.5L12.5 6" />
  {:else if priority === 'urgent'}<path d="M8 2v7m0 4v.1" stroke-width="2.5" />
  {:else}<path d="M3 8h2m2 0h2m2 0h2" />{/if}
</svg>
