<!--
  NavList: j / k focus the next / previous NavIssueRow in a `[data-nav-list]`
  container; Enter then follows the focused link natively. Mount once per page.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  import { m } from '@/lib/i18n';
  import { walkRowsHotkeys } from '@/lib/svelte/hotkeys.svelte';

  let { children, class: className }: { children?: Snippet; class?: string } = $props();

  $effect(() =>
    walkRowsHotkeys('[data-nav-list] [data-nav-row]', 'Lists', m.editor_hotkey_next_issue(), m.editor_hotkey_prev_issue()),
  );
</script>

<div data-nav-list class={className}>
  {@render children?.()}
</div>
