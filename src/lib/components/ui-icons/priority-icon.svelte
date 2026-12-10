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
    low: 'text-muted-foreground',
    medium: 'text-muted-foreground',
    high: 'text-muted-foreground',
    urgent: 'text-destructive',
  };

  // Filled bar count per variant; urgent uses the dot glyph instead.
  const ACTIVE_BARS: Record<Priority, number> = {
    none: 0,
    low: 1,
    medium: 2,
    high: 3,
    urgent: 0,
  };

  let { priority, size = 16, class: className, ...rest }: PriorityIconProps = $props();

  const active = $derived(ACTIVE_BARS[priority]);
</script>

{#if priority === 'urgent'}
  <svg
    data-slot="priority-icon"
    data-priority={priority}
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    role="img"
    aria-label={m.editor_priority_urgent()}
    class={className ? cn('shrink-0', PRIORITY_CLASS[priority], className) : `shrink-0 ${PRIORITY_CLASS[priority]}`}
    {...rest}
  >
    <circle cx="8" cy="8" r="5.5" fill="currentColor" />
  </svg>
{:else}
  <svg
    data-slot="priority-icon"
    data-priority={priority}
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    role="img"
    aria-label={priority === 'none' ? PRIORITY_LABEL.none : `${PRIORITY_LABEL[priority]} priority`}
    class={className ? cn('shrink-0', PRIORITY_CLASS[priority], className) : `shrink-0 ${PRIORITY_CLASS[priority]}`}
    {...rest}
  >
    <rect x="2" y="9.5" width="3" height="3.5" rx="1" fill="currentColor" opacity={active > 0 ? 1 : 0.3} />
    <rect x="6.5" y="6.5" width="3" height="6.5" rx="1" fill="currentColor" opacity={active > 1 ? 1 : 0.3} />
    <rect x="11" y="3.5" width="3" height="9.5" rx="1" fill="currentColor" opacity={active > 2 ? 1 : 0.3} />
  </svg>
{/if}
