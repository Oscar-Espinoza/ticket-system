<!--
  Star toggle for anything favoritable. Pass `initial` when the server already
  knows the state; otherwise it's looked up once on mount.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import StarIcon from '@lucide/svelte/icons/star';

  import { isFavorited, toggleFavorite } from '@/lib/actions/favorites';
  import { Button } from '@/lib/components/ui/button';
  import type { FavoriteTarget } from '@/lib/favorite-targets';
  import { cn } from '@/lib/utils';
  import { loadWithPage } from '@/lib/svelte/load-with-page.svelte';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';

  let {
    targetType,
    targetId,
    initial,
    class: className,
  }: {
    targetType: FavoriteTarget;
    targetId: string;
    initial?: boolean;
    class?: string;
  } = $props();

  // useState(initial ?? false): seeded once.
  // svelte-ignore state_referenced_locally
  let favorited = $state(initial ?? false);
  const request = new ActionRunner();

  loadWithPage(() => [targetType, targetId], (_keys, isCurrent) => {
    if (initial !== undefined) return;
    void isFavorited(targetType, targetId).then((value) => {
      if (isCurrent()) favorited = value;
    });
  });

  async function toggle() {
    const optimistic = !favorited;
    favorited = optimistic;
    const result = await request.run(() => toggleFavorite({ targetType, targetId }));
    favorited = result ? result.favorited : !optimistic;
  }

  const label = $derived(favorited ? m.editor_fav_remove() : m.editor_fav_add());
</script>

<Button
  variant="ghost"
  size="icon-sm"
  aria-label={label}
  aria-pressed={favorited}
  title={label}
  disabled={request.pending}
  onclick={toggle}
  class={className}
>
  <StarIcon class={cn(favorited && 'fill-amber-400 text-amber-400')} />
</Button>
