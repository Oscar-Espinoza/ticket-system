<!--
  The "Display" popover (Shift+V): layout, grouping, sub-grouping, ordering,
  toggles and visible properties — all written through useDisplayOptions().
  Defers loading the Popover/Select/Switch popover body until first open.
-->
<script module lang="ts">
  import type { IssueViewDefinition } from '@/lib/components/issues/views';

  /** The parts of an IssueViewDefinition the menu reads. */
  export type DisplayMenuView = Pick<IssueViewDefinition, 'id' | 'label' | 'icon' | 'caps'>;
</script>

<script lang="ts">
  import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';

  import { m } from '@/lib/i18n';
  import { Button } from '@/lib/components/ui/button';
  import { registerHotkeys } from '@/lib/svelte/hotkeys.svelte';

  let {
    views,
    layout,
    onLayoutChange,
  }: {
    views: DisplayMenuView[];
    layout: string;
    onLayoutChange: (id: string) => void;
  } = $props();

  let open = $state(false);
  let mounted = $state(false);

  $effect(() =>
    registerHotkeys([
      {
        key: 'v',
        shift: true,
        scope: 'Issues',
        description: m.common_hotkey_display_options(),
        handler: () => {
          mounted = true;
          open = !open;
        },
      },
    ]),
  );
</script>

{#if mounted || open}
  {#await import('./display-menu-popover.svelte') then { default: DisplayMenuPopover }}
    <DisplayMenuPopover {views} {layout} {onLayoutChange} bind:open />
  {/await}
{:else}
  <Button
    variant="ghost"
    size="sm"
    aria-label={m.issues_display_options_aria()}
    aria-haspopup="dialog"
    aria-expanded={false}
    class="text-muted-foreground"
    onclick={() => {
      mounted = true;
      open = true;
    }}
  >
    <SlidersHorizontalIcon />
    {m.issues_display()}
  </Button>
{/if}
