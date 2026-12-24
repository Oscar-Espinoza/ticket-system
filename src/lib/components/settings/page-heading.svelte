<!-- The top of a settings page: its name (also in the browser tab) and what it is for. -->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    title,
    tab = title,
    description,
    children,
  }: {
    title: string;
    /** The browser tab, when it says more than the title. */
    tab?: string;
    description?: string;
    /** Instead of, or after, `description`. */
    children?: Snippet;
  } = $props();
</script>

<svelte:head>
  <title>{tab}</title>
</svelte:head>

<h1 class="text-xl font-medium">{title}</h1>
<p class="mt-1 mb-8 text-sm text-muted-foreground">
  {description}
  {@render children?.()}
</p>
