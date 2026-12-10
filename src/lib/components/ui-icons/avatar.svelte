<script module lang="ts">
  export interface AvatarProps {
    /** Display name — source of the deterministic initials. */
    name?: string | null;
    /** GitHub image URL; falls back to initials when absent or failing. */
    src?: string | null;
    /** 20 or 24 px. */
    size?: 20 | 24;
    class?: string;
  }

  function initialsOf(name?: string | null): string {
    const words = name?.trim().split(/\s+/).filter(Boolean) ?? [];
    if (words.length === 0) return '?';
    const first = words[0][0];
    const last = words.length > 1 ? words[words.length - 1][0] : '';
    return `${first}${last}`.toUpperCase();
  }
  const AVATAR_BASE =
    'group/avatar relative flex shrink-0 rounded-full select-none after:absolute after:inset-0 after:rounded-full after:border after:border-border after:mix-blend-darken data-[size=lg]:size-10 data-[size=sm]:size-6 dark:after:mix-blend-lighten';
  const AVATAR_20 = `${AVATAR_BASE} size-5`;
  const AVATAR_24 = `${AVATAR_BASE} size-8`;
  const FALLBACK_20 =
    'flex size-full items-center justify-center rounded-full bg-muted text-muted-foreground group-data-[size=sm]/avatar:text-xs text-xs';
  const FALLBACK_24 =
    'flex size-full items-center justify-center rounded-full bg-muted text-sm text-muted-foreground group-data-[size=sm]/avatar:text-xs';
</script>

<script lang="ts">
  import { cn } from '@/lib/utils';
  import { Avatar as AvatarRoot, AvatarFallback, AvatarImage } from '@/lib/components/ui/avatar';

  let { name, src, size = 24, class: className }: AvatarProps = $props();
</script>

<!-- 24px = the sm primitive (size-6); 20px overrides the default size-8. -->
{#if src}
  <AvatarRoot size={size === 24 ? 'sm' : 'default'} class={cn(size === 20 && 'size-5', className)}>
    <AvatarImage {src} alt={name ?? ''} />
    <AvatarFallback class={size === 20 ? 'text-xs' : undefined}>
      {initialsOf(name)}
    </AvatarFallback>
  </AvatarRoot>
{:else}
  <div
    data-slot="avatar"
    data-size={size === 24 ? 'sm' : 'default'}
    class={className ? cn(size === 20 ? AVATAR_20 : AVATAR_24, className) : size === 20 ? AVATAR_20 : AVATAR_24}
  >
    <span data-slot="avatar-fallback" class={size === 20 ? FALLBACK_20 : FALLBACK_24}>
      {initialsOf(name)}
    </span>
  </div>
{/if}
