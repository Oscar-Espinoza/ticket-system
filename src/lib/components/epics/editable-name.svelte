<!-- The title of an epic or initiative, edited in place: Enter or leaving saves, Esc restores. -->
<script lang="ts">
  import { Textarea } from '@/lib/components/ui/textarea';

  let {
    name,
    label,
    maxLength,
    canWrite = true,
    onSave,
  }: {
    name: string;
    label: string;
    maxLength: number;
    canWrite?: boolean;
    onSave: (name: string) => void;
  } = $props();

  // Starts again from the saved name whenever that changes.
  let draft = $derived(name);

  const commit = () => {
    const next = draft.trim().slice(0, maxLength);
    if (!next) draft = name;
    else if (next !== name) onSave(next);
  };
</script>

<Textarea
  aria-label={label}
  bind:value={draft}
  rows={1}
  maxlength={maxLength}
  readonly={!canWrite}
  onblur={commit}
  onkeydown={(e) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    if (e.key === 'Escape') draft = name;
    e.currentTarget.blur();
  }}
  class="min-h-0 flex-1 resize-none border-transparent bg-transparent px-1 py-0.5 text-xl font-medium shadow-none hover:border-border dark:bg-transparent"
/>
