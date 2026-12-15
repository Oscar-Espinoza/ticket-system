<script lang="ts">
  import { mark, type Brand } from '@/lib/branding';
  let { brand }: { brand: Brand } = $props();
</script>

{#if brand.image}
  <img src={brand.image} alt="" width="32" height="32" class="shrink-0 rounded-sm" style:background={brand.plate} />
{:else}
  <svg aria-hidden="true" class="shrink-0 text-primary" width="32" height="32" viewBox="0 0 32 32">
    <path fill="currentColor" d={mark} />
  </svg>
{/if}
