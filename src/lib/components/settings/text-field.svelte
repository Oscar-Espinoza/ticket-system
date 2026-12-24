<!-- A form field for text: one line, or a box with `multiline`. Typing clears the reason it was refused. -->
<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type { HTMLInputAttributes, HTMLTextareaAttributes } from 'svelte/elements';

  import { Input } from '@/lib/components/ui/input';
  import { Textarea } from '@/lib/components/ui/textarea';
  import Field from './field.svelte';

  type FieldProps = Pick<ComponentProps<typeof Field>, 'label' | 'hint' | 'form' | 'field'>;
  type Attributes = Omit<HTMLInputAttributes, 'form' | 'value' | 'id' | 'oninput'> & Pick<HTMLTextareaAttributes, 'rows'>;

  let {
    id,
    label,
    hint,
    form,
    field,
    value = $bindable(''),
    multiline = false,
    ...attributes
  }: FieldProps & Attributes & { id?: string; value?: string; multiline?: boolean } = $props();

  const oninput = () => form?.clear(field);
</script>

<Field {id} {label} {hint} {form} {field}>
  {#snippet children(control)}
    {#if multiline}
      <Textarea {...attributes as HTMLTextareaAttributes} {...control} bind:value {oninput} />
    {:else}
      <Input {...attributes} {...control} bind:value {oninput} />
    {/if}
  {/snippet}
</Field>
