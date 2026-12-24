<script lang="ts">
  import BanIcon from '@lucide/svelte/icons/ban';

  import { OptionPicker, type Option, type PickerPopoverProps } from '@/lib/components/issue-pickers';
  import { m } from '@/lib/i18n';
  import MilestoneGlyph from './milestone-glyph.svelte';

  let { value, milestones, open = $bindable(), ...popover }: PickerPopoverProps & {
    value: string | null;
    milestones: { id: string; name: string }[];
    onChange: (value: string | null) => void;
  } = $props();

  const options = $derived<Option<string | null>[]>([
    { value: null, label: m.projects_no_milestone(), keywords: ['No milestone', 'Remove'] },
    ...milestones.map(({ id, name }) => ({ value: id, label: name })),
  ]);
</script>

<OptionPicker {...popover} bind:open {value} {options} placeholder={m.projects_set_milestone()} empty={m.projects_milestone_not_found()} class="w-64">
  {#snippet icon(id)}
    {#if id}<MilestoneGlyph class="text-muted-foreground" />{:else}<BanIcon class="text-muted-foreground" />{/if}
  {/snippet}
</OptionPicker>
