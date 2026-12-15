<script module lang="ts">
  import { m } from '@/lib/i18n';
  import Access from './access-link.svelte';

  export { guestAction, adminAction };
</script>

{#snippet guestAction()}
  <p class="max-w-sm text-sm text-muted-foreground">{m.common_guest_access()}</p>
  <Access />
{/snippet}

{#snippet adminAction()}<Access />{/snippet}
