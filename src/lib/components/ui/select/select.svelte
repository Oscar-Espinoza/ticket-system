<script lang="ts">
  import { Select as SelectPrimitive, type SelectSingleRootProps } from 'bits-ui';

  let {
    open = $bindable(false),
    value = $bindable(),
    ...restProps
  }: Omit<SelectSingleRootProps, 'type'> = $props();
</script>

<SelectPrimitive.Root type="single" bind:open bind:value {...restProps} />
