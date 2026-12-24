<script lang="ts">
  import { m } from '@/lib/i18n';

  import { deleteProject } from '@/lib/actions/project-settings';
  import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
  } from '@/lib/components/ui/alert-dialog';
  import { Button } from '@/lib/components/ui/button';
  import { Input } from '@/lib/components/ui/input';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import Field from './field.svelte';

  let { projectId, name }: { projectId: string; name: string } = $props();

  const form = new FormRunner();
  let confirm = $state('');

  function submit(event: SubmitEvent) {
    event.preventDefault();
    // It redirects to the dashboard when it works.
    void form.submit(() => deleteProject({ projectId, confirm }));
  }
</script>

<section class="flex flex-col gap-3">
  <div>
    <h2 class="text-base font-medium text-destructive">{m.settings_project_delete_title()}</h2>
    <p class="mt-1 text-sm text-muted-foreground">
      {m.settings_project_delete_desc()}
    </p>
  </div>
  <AlertDialog
    onOpenChange={(open) => {
      if (!open) confirm = '';
    }}
  >
    <AlertDialogTrigger>
      {#snippet child({ props })}
        <Button {...props} variant="destructive" class="w-fit">{m.settings_project_delete_menu()}</Button>
      {/snippet}
    </AlertDialogTrigger>
    <AlertDialogContent>
      <form onsubmit={submit} class="contents">
        <AlertDialogHeader>
          <AlertDialogTitle>{m.settings_project_delete_confirm_title({ name })}</AlertDialogTitle>
          <AlertDialogDescription>
            {@const parts = m.settings_project_delete_confirm_desc({ name: '\u0000' }).split('\u0000')}
            {parts[0]}<strong class="text-foreground">{name}</strong>{parts[1]}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Field id="delete-confirm" label={m.settings_project_name_field()} error={form.errors.confirm}>
          <Input
            id="delete-confirm"
            bind:value={confirm}
            autocomplete="off"
            aria-invalid={!!form.errors.confirm}
          />
        </Field>
        <AlertDialogFooter>
          <AlertDialogCancel type="button">{m.common_cancel()}</AlertDialogCancel>
          {#if form.errors.form}
            <p role="alert" class="mb-2 text-sm text-destructive">{form.errors.form}</p>
          {/if}
          <Button
            type="submit"
            variant="destructive"
            pending={form.pending}
            disabled={confirm.trim() !== name}
          >
            {m.settings_project_delete_title()}
          </Button>
        </AlertDialogFooter>
      </form>
    </AlertDialogContent>
  </AlertDialog>
</section>
