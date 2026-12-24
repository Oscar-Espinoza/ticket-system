<!-- The row that adds or edits a label or a workflow state: colour, name and description. Esc closes it. -->
<script lang="ts">
  import { untrack } from 'svelte';

  import { Button } from '@/lib/components/ui/button';
  import { Input } from '@/lib/components/ui/input';
  import { m } from '@/lib/i18n';
  import { FormRunner, type ActionFailure } from '@/lib/svelte/action-runner.svelte';
  import ColorPicker from './workflow/color-picker.svelte';

  type Values = { name: string; color: string; description: string };

  let {
    initial,
    nameLabel,
    colorLabel,
    submit,
    maxName,
    maxDescription,
    save,
    onDone,
  }: {
    initial: { name?: string; color: string; description?: string | null };
    nameLabel: string;
    colorLabel: string;
    /** Label of the submit button. */
    submit: string;
    maxName: number;
    maxDescription: number;
    save: (values: Values) => Promise<{ ok: true } | ActionFailure>;
    /** Called with the saved name, or without one when it was cancelled. */
    onDone: (saved?: string) => void;
  } = $props();

  let { name = '', color, description } = $state(untrack(() => ({ ...initial, description: initial.description ?? '' })));
  const form = new FormRunner();

  async function onsubmit(event: SubmitEvent) {
    event.preventDefault();
    if (await form.submit(() => save({ name, color, description }))) onDone(name.trim());
  }
</script>

<li class="px-3 py-2">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <form
    {onsubmit}
    onkeydown={(e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onDone();
    }}
    class="flex flex-col gap-2 sm:flex-row sm:items-center"
  >
    <div class="flex flex-1 items-center gap-2">
      <ColorPicker value={color} onChange={(next) => (color = next)} label={colorLabel} />
      <Input
        autofocus
        bind:value={name}
        oninput={() => form.clear()}
        placeholder={nameLabel}
        maxlength={maxName}
        aria-label={nameLabel}
        aria-invalid={form.errors.name ? true : undefined}
        class="h-7 w-40"
      />
      <Input
        bind:value={description}
        placeholder={m.settings_labels_description_optional()}
        maxlength={maxDescription}
        aria-label={m.common_description()}
        class="h-7 min-w-0 flex-1"
      />
    </div>
    <div class="flex justify-end gap-1.5">
      <Button type="button" variant="ghost" size="sm" onclick={() => onDone()}>{m.common_cancel()}</Button>
      <Button type="submit" size="sm" pending={form.pending} disabled={!name.trim()}>{submit}</Button>
    </div>
  </form>
  {#if form.error}<p role="alert" class="mt-1.5 text-xs text-destructive">{form.error}</p>{/if}
</li>
