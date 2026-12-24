<!-- Rename / re-describe / (un)share a saved view. -->
<script lang="ts">
  import { toast } from 'svelte-sonner';

  import { updateView } from '@/lib/actions/views';
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';
  import { Switch } from '@/lib/components/ui/switch';
  import { Textarea } from '@/lib/components/ui/textarea';
  import { m } from '@/lib/i18n';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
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
  let error = $state<string | null>(null);
  const request = new ActionRunner();

  async function save() {
    const done = await request.run(
      () => updateView({
        id: view.id,
        name,
        description,
        // Only send `shared` when it changed — sharing needs write access.
        ...(shared !== view.shared && { shared }),
      }),
      (failure) => (error = failure.error),
    );
    if (!done) return;
    toast.success(m.editor_view_updated());
    // The action wrapper already refreshed the page data.
    onClose();
  }
</script>

<FormDialog
  {onClose}
  title={m.editor_view_edit_title()}
  description={m.editor_view_edit_desc()}
  hideDescription
  submit={m.common_save()}
  onSubmit={save}
  pending={request.pending}
  disabled={!name.trim()}
  {error}
>
  <div class="flex flex-col gap-1.5">
    <Label for={`${uid}-name`}>{m.common_name()}</Label>
    <!-- svelte-ignore a11y_autofocus -->
    <Input
      id={`${uid}-name`}
      bind:value={() => name, (v) => {
        name = v ?? '';
        error = null;
      }}
      maxlength={80}
      autofocus
    />
  </div>
  <div class="flex flex-col gap-1.5">
    <Label for={`${uid}-description`}>{m.common_description()}</Label>
    <Textarea id={`${uid}-description`} bind:value={description} maxlength={500} rows={2} />
  </div>
  {#if view.canShare || view.shared}
    <div class="flex items-center justify-between gap-4">
      <Label for={`${uid}-shared`}>{m.editor_view_share()}</Label>
      <Switch id={`${uid}-shared`} bind:checked={shared} disabled={!view.canShare} />
    </div>
  {/if}
</FormDialog>
