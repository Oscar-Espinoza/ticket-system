<!--
  "New workspace" dialog: name → URL slug (derived until edited). Opens the
  new workspace on success. CreateWorkspaceTrigger (create-workspace-trigger.svelte)
  is the sidebar entry point that also registers the palette command.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { goto } from '$app/navigation';
  import { toast } from 'svelte-sonner';

  import { slugify } from '@/lib/workspace-slug';
  import { createWorkspace } from '@/lib/actions/workspaces';
  import Field from '@/lib/components/settings/field.svelte';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { Input } from '@/lib/components/ui/input';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import FormDialog from '@/lib/components/form-dialog.svelte';

  let {
    open = $bindable(false),
    onOpenChange,
  }: {
    open: boolean;
    onOpenChange?: (open: boolean) => void;
  } = $props();

  let name = $state('');
  /** null until it is edited: it follows the name. */
  let slug = $state<string | null>(null);
  const form = new FormRunner();

  function reset() {
    name = '';
    slug = null;
    form.clear();
  }

  function setOpen(next: boolean) {
    open = next;
    onOpenChange?.(next);
  }

  async function submit() {
    const result = await form.submit(() => createWorkspace({ name, slug: slug ?? slugify(name) }));
    if (!result) return;
    toast.success(m.projects_ws_created());
    setOpen(false);
    reset();
    void goto(`/dashboard/workspaces/${result.slug}`);
  }
</script>

<FormDialog
  {form}
  {open}
  onClose={() => {
    setOpen(false);
    reset();
  }}
  title={m.projects_ws_create()}
  description={m.projects_ws_create_desc()}
  submit={m.projects_ws_create()}
  onSubmit={submit}
  disabled={!name.trim()}
>
  <TextField
    {form}
    field="name"
    label={m.common_name()}
    bind:value={() => name, (typed) => {
      name = typed;
      if (slug === null) form.clear('slug');
    }}
    autofocus
    maxlength={60}
    placeholder={m.projects_ws_name_placeholder()}
  />
  <Field {form} field="slug" label={m.projects_ws_url()}>
    {#snippet children(control)}
      <div class="flex items-center gap-1 text-sm text-muted-foreground">
        <span class="shrink-0">{m.projects_ws_url_prefix()}</span>
        <Input
          {...control}
          bind:value={() => slug ?? slugify(name), (typed) => (slug = typed.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
          oninput={() => form.clear('slug')}
          maxlength={40}
          placeholder={m.projects_ws_slug_placeholder()}
          class="font-mono"
        />
      </div>
    {/snippet}
  </Field>
</FormDialog>
