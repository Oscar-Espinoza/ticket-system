<script lang="ts">
  import ArrowRight from '@lucide/svelte/icons/arrow-right';

  let { href, label }: { href: string; label: string } = $props();
  const external = $derived(href.startsWith('https://'));
</script>

<a
  {href}
  target={external ? '_blank' : undefined}
  rel={external ? 'noreferrer' : undefined}
  class="inline-flex min-h-8 max-w-full items-center gap-1 rounded-sm text-sm font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring"
>
  {label} <ArrowRight class="size-3.5 shrink-0" aria-hidden="true" />
</a>
