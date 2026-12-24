<!--
  Name / describe / share a new saved view built from the current filters and
  display options, then open it. Remount ({#key}) per open to reset the form.
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { toast } from 'svelte-sonner';

  import { createView } from '@/lib/actions/views';
  import { m } from '@/lib/i18n';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { Label } from '@/lib/components/ui/label';
  import { Switch } from '@/lib/components/ui/switch';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';

  let {
    open,
    onOpenChange,
    projectId,
    filters,
    display,
    canShare,
    defaultName = '',
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    projectId: string;
    filters: Record<string, unknown>;
    display: Record<string, unknown>;
    /** Members with write access may share views with the whole project. */
    canShare: boolean;
    defaultName?: string;
  } = $props();

  const uid = $props.id();
  // useState(defaultName): seeded once per mount.
  // svelte-ignore state_referenced_locally
  let name = $state(defaultName);
  let description = $state('');
  let shared = $state(false);
  const form = new FormRunner();

  async function submit() {
    if (!name.trim()) {
      form.refuse(m.editor_view_name_required(), 'name');
      return;
    }
    const result = await form.submit(() =>
      createView({ projectId, name, description, shared: canShare && shared, filters, display }),
    );
    if (!result) return;
    toast.success(m.editor_view_saved({ name: name.trim() }));
    onOpenChange(false);
    await goto(`/dashboard/projects/${result.projectId}/views/${result.id}`);
  }
</script>

{#snippet descriptionLabel()}
  {m.common_description()} <span class="font-normal text-muted-foreground">({m.common_optional().toLowerCase()})</span>
{/snippet}

<FormDialog
  {form}
  {open}
  onClose={() => onOpenChange(false)}
  title={m.editor_view_save_title()}
  description={m.editor_view_save_desc()}
  submit={m.editor_view_save_title()}
  onSubmit={submit}
>
  <TextField
    {form}
    field="name"
    label={m.common_name()}
    bind:value={name}
    maxlength={80}
    autofocus
    placeholder={m.editor_view_name_placeholder()}
  />
  <TextField label={descriptionLabel} bind:value={description} multiline maxlength={500} rows={2} />
  {#if canShare}
    <div class="flex items-center justify-between gap-4">
      <Label for={`${uid}-shared`} class="flex flex-col items-start gap-0.5">
        {m.editor_view_share()}
        <span class="text-xs font-normal text-muted-foreground">{m.editor_view_share_body()}</span>
      </Label>
      <Switch id={`${uid}-shared`} bind:checked={shared} />
    </div>
  {/if}
</FormDialog>
