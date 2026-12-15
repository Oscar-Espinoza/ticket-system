<script lang="ts">
  import { m } from '@/lib/i18n';
  import { Button } from '@/lib/components/ui/button';

  let result = $state<'copied' | 'manual'>();
  async function copy() {
    try {
      await navigator.clipboard.writeText(m.common_request_text());
      result = 'copied';
    } catch {
      result = 'manual';
    }
  }
</script>

<div class="mt-3 grid justify-items-start gap-2 text-left">
  <Button variant="outline" onclick={copy}>{m.common_ask_link()}</Button>
  {#if result}
    <p role="status" class="select-all text-sm text-muted-foreground">
      {result === 'copied' ? m.common_request_copied() : m.common_request_text()}
    </p>
  {/if}
</div>
