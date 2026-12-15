<script lang="ts">
  import { m } from '@/lib/i18n';
  import Branding from '@/lib/components/app-shell/branding.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.settings_brand_title()} · {data.workspace.name}</title></svelte:head>
{#key data.workspace.id}
  <Branding workspace={data.workspace} />
{/key}
