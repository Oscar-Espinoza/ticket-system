<!--
  Comment / reply / edit box. `onSubmit`
  resolves false on failure, which restores the text so nothing typed is lost.
-->
<script lang="ts">
  import { untrack } from 'svelte';

  import { MarkdownEditor } from '@/lib/components/editor';
  import { Button } from '@/lib/components/ui/button';
  import { m } from '@/lib/i18n';
  import { COMMENT_MAX_LENGTH } from '@/lib/timeline';

  let {
    initialValue = '',
    placeholder = m.editor_comment_placeholder(),
    submitLabel = m.editor_comment_submit(),
    autoFocus,
    onSubmit,
    onCancel,
  }: {
    initialValue?: string;
    placeholder?: string;
    submitLabel?: string;
    autoFocus?: boolean;
    onSubmit: (body: string) => Promise<boolean> | boolean;
    onCancel?: () => void;
  } = $props();

  // useState(initialValue): the first value only.
  let draft = $state(untrack(() => initialValue));
  let failed = $state(false);
  let pending = $state(false);
  const empty = $derived(!draft.trim());

  async function submit() {
    const body = draft.trim();
    if (!body || pending) return;
    pending = true;
    failed = false;
    const submitted = draft;
    try {
      failed = !(await onSubmit(body));
      if (!failed && draft === submitted) draft = '';
    } catch {
      failed = true;
    } finally {
      pending = false;
    }
  }
</script>

<MarkdownEditor
  aria-label={placeholder.replace(/…$/, '')}
  value={draft}
  onChange={(next) => (draft = next)}
  onSubmit={submit}
  {onCancel}
  {placeholder}
  {autoFocus}
  maxLength={COMMENT_MAX_LENGTH}
  textareaClassName="min-h-12"
>
  {#snippet actions()}
    {#if onCancel}
      <Button type="button" size="xs" variant="ghost" onclick={onCancel}>{m.common_cancel()}</Button>
    {/if}
    <Button type="button" size="xs" disabled={empty || pending} title={m.editor_comment_submit_hint()} onclick={submit}>
      {failed ? m.common_retry() : submitLabel}
    </Button>
  {/snippet}
</MarkdownEditor>
{#if failed}
  <p role="alert" class="mt-1 text-xs text-destructive">{m.common_failed_comment()}</p>
{/if}
