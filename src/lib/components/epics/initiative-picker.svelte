<script lang="ts">
  import CircleDashedIcon from '@lucide/svelte/icons/circle-dashed';
  import TargetIcon from '@lucide/svelte/icons/target';

  import { OptionPicker, type Option, type PickerPopoverProps } from '@/lib/components/issue-pickers';
  import { m } from '@/lib/i18n';

  let { value, initiatives, open = $bindable(), ...popover }: PickerPopoverProps & {
    value: string | null;
    initiatives: { id: string; name: string }[];
    onChange: (value: string | null) => void;
  } = $props();

  const options = $derived<Option<string | null>[]>([
    { value: null, label: m.projects_no_initiative(), keywords: ['No initiative', 'Remove'] },
    ...initiatives.map(({ id, name }) => ({ value: id, label: name })),
  ]);
</script>

<OptionPicker {...popover} bind:open {value} {options} placeholder={m.projects_set_initiative()} empty={m.projects_initiative_not_found()} class="w-64">
  {#snippet icon(id)}
    {#if id}<TargetIcon class="text-muted-foreground" />{:else}<CircleDashedIcon class="text-muted-foreground" />{/if}
  {/snippet}
</OptionPicker>
