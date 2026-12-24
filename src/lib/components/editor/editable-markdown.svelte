<!-- Markdown shown as text and edited in place: ⌘Enter saves, Esc cancels. -->
<script lang="ts">
  import PencilIcon from '@lucide/svelte/icons/pencil';

  import { Button } from '@/lib/components/ui/button';
  import { m } from '@/lib/i18n';
  import Markdown from './markdown.svelte';
  import MarkdownEditor from './markdown-editor.svelte';

  let {
    label = m.common_description(),
    text,
    maxLength,
    canWrite = true,
    cornerEdit = true,
    placeholder,
    none = m.projects_no_description(),
    write = m.projects_write_description(),
    edit = m.common_edit(),
    onSave,
  }: {
    label?: string;
    text: string | null;
    maxLength: number;
    canWrite?: boolean;
    /** The edit button sits in the corner and shows on hover; otherwise always, under the text. */
    cornerEdit?: boolean;
    placeholder?: string;
    /** What the reader sees when there is no text. */
    none?: string;
    write?: string;
    edit?: string;
    onSave: (text: string | null) => void;
  } = $props();

  let editing = $state(false);
  let draft = $state('');

  const start = () => {
    draft = text ?? '';
    editing = true;
  };
  const commit = () => {
    editing = false;
    const next = draft.trim() ? draft : null;
    if (next !== text) onSave(next);
  };
</script>

{#if editing}
  <div class="flex flex-col gap-2">
    <MarkdownEditor
      autoFocus
      aria-label={label}
      value={draft}
      onChange={(next) => (draft = next)}
      onSubmit={commit}
      onCancel={() => (editing = false)}
      {placeholder}
      {maxLength}
    />
    <div class="flex items-center justify-end gap-2">
      <span class="mr-auto text-xs text-muted-foreground">{m.projects_description_shortcuts()}</span>
      <Button size="sm" variant="outline" onclick={() => (editing = false)}>{m.common_cancel()}</Button>
      <Button size="sm" onclick={commit}>{m.common_save()}</Button>
    </div>
  </div>
{:else}
  <section aria-label={label} class="group relative">
    {#if text}
      <Markdown source={text} />
    {:else}
      <p class="text-sm text-muted-foreground">{none}</p>
    {/if}
    {#if canWrite}
      <Button
        variant="ghost"
        size="xs"
        class={[
          'mt-2',
          text && cornerEdit && 'absolute -top-1 right-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        ]}
        onclick={start}
      >
        <PencilIcon />
        {text ? edit : write}
      </Button>
    {/if}
  </section>
{/if}
