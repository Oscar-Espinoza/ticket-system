<!-- Rename / re-describe / (un)share a saved view. -->
<script lang="ts">
  import { toast } from 'svelte-sonner';

  import { updateView } from '@/lib/actions/views';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { Label } from '@/lib/components/ui/label';
  import { Switch } from '@/lib/components/ui/switch';
  import { m } from '@/lib/i18n';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';
  import type { ViewListItem } from './view-list.svelte';

  let { view, onClose }: { view: ViewListItem; onClose: () => void } = $props();

  const uid = $props.id();
  // Seeded once per mount (the list remounts this per view with {#key}).
  // svelte-ignore state_referenced_locally
  let name = $state(view.name);
  // svelte-ignore state_referenced_locally
  let description = $state(view.description ?? '');
  // svelte-ignore state_referenced_locally
  let shared = $state(view.shared);
  const form = new FormRunner();

  async function save() {
    const done = await form.submit(() =>
      updateView({
        id: view.id,
        name,
        description,
        // Only send `shared` when it changed — sharing needs write access.
        ...(shared !== view.shared && { shared }),
      }),
    );
    if (!done) return;
    toast.success(m.editor_view_updated());
    // The action wrapper already refreshed the page data.
    onClose();
  }
</script>

<FormDialog
  {form}
  {onClose}
  title={m.editor_view_edit_title()}
  description={m.editor_view_edit_desc()}
  hideDescription
  submit={m.common_save()}
  onSubmit={save}
  disabled={!name.trim()}
>
  <TextField
    {form}
    field="name"
    label={m.common_name()}
    bind:value={name}
    maxlength={80}
    autofocus
  />
  <TextField label={m.common_description()} bind:value={description} multiline maxlength={500} rows={2} />
  {#if view.canShare || view.shared}
    <div class="flex items-center justify-between gap-4">
      <Label for={`${uid}-shared`}>{m.editor_view_share()}</Label>
      <Switch id={`${uid}-shared`} bind:checked={shared} disabled={!view.canShare} />
    </div>
  {/if}
</FormDialog>
