<!-- A labelled Select over a fixed list of options (string, number or null values). -->
<script lang="ts" generics="T extends string | number | null">
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import WidgetField from './widget-field.svelte';

  let {
    label,
    value,
    options,
    format,
    onChange,
  }: {
    label: string;
    value: T;
    options: readonly T[];
    format: (value: T) => string;
    onChange: (value: T) => void;
  } = $props();

</script>

<WidgetField {label}>
  <SelectMenu
    size="sm"
    class="w-full"
    options={options.map((o) => ({ value: o, label: format(o) }))}
    {value}
    {onChange}
    aria-label={label}
  />
</WidgetField>
