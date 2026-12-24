<!-- Name a new API key. Mounted while open. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { createApiKey, type ApiKeyView } from '@/lib/actions/api-keys';
  import Field from '@/lib/components/settings/field.svelte';
  import { Button } from '@/lib/components/ui/button';
  import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
  } from '@/lib/components/ui/dialog';
  import { Input } from '@/lib/components/ui/input';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';

  let {
    onClose,
    onCreated,
  }: {
    onClose: () => void;
    onCreated: (apiKey: ApiKeyView, key: string) => void;
  } = $props();

  let name = $state('');
  let error = $state<string>();
  const request = new ActionRunner();

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const result = await request.run(
      () => createApiKey({ name }),
      (failure) => {
        if (failure.field) error = failure.error;
        else toast.error(failure.error);
      },
    );
    if (result) onCreated(result.apiKey, result.key);
  }
</script>

<Dialog
  bind:open={() => true, (open) => {
    if (!open) onClose();
  }}
>
  <DialogContent>
    <form onsubmit={submit} novalidate class="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{m.settings_int_create_key_title()}</DialogTitle>
        <DialogDescription>{m.settings_int_create_key_desc()}</DialogDescription>
      </DialogHeader>
      <Field id="api-key-name" label={m.common_name()} hint={m.settings_int_key_name_hint()} {error}>
        <Input
          id="api-key-name"
          bind:value={() => name, (v) => {
            name = v;
            error = undefined;
          }}
          maxlength={60}
          autofocus
          autocomplete="off"
          aria-invalid={!!error}
          aria-describedby={error ? 'api-key-name-error' : undefined}
        />
      </Field>
      {#if !name.trim()}<p class="text-xs text-muted-foreground">{m.common_required_name()}</p>{/if}
      <DialogFooter>
        <Button type="button" variant="ghost" onclick={onClose}>{m.common_cancel()}</Button>
        <Button type="submit" pending={request.pending} disabled={!name.trim()}>
          {m.settings_int_create_key()}
        </Button>
      </DialogFooter>
    </form>
  </DialogContent>
</Dialog>
