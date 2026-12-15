<script lang="ts">
  import { page } from '$app/state';
  import { m } from '@/lib/i18n';
  import { Button } from '@/lib/components/ui/button';
  import { toast } from 'svelte-sonner';

  let { topic }: { topic: 'github' | 'hooks' | 'email' | 'push' | 'cron' } = $props();
  const instructions = $derived.by(() => {
    switch (topic) {
      case 'github': return m.common_setup_github({ callback: new URL('/api/auth/callback/github', page.url.origin).href });
      case 'hooks': return m.common_setup_hooks();
      case 'email': return m.common_setup_email();
      case 'push': return m.common_setup_push();
      case 'cron': return m.common_setup_cron();
    }
  });
  let manual = $state(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(instructions);
      manual = false;
      toast.success(m.common_setup_copied());
    } catch {
      manual = true;
    }
  }
</script>

<details class="min-w-0 text-sm leading-5">
  <summary class="cursor-pointer py-2 font-medium text-primary hover:underline">{m.common_setup_help()}</summary>
  <div class="mt-1 grid min-w-0 gap-2 rounded-lg border bg-muted/30 p-3">
    {#if manual}<span role="alert">{m.common_setup_manual()}</span>{/if}
    <p class="select-all text-muted-foreground [overflow-wrap:anywhere]">{instructions}</p>
    <div class="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" onclick={copy}>{m.common_setup_copy()}</Button>
      {#if topic === 'github'}
        <Button href="https://github.com/settings/applications/new" target="_blank" rel="noreferrer" size="sm" variant="outline">{m.common_github_register()}</Button>
      {/if}
    </div>
  </div>
</details>
