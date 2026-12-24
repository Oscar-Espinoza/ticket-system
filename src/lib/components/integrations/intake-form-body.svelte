<!-- The intake form itself: form state + pending. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';

  import { submitIntakeRequest, type IntakeRequest } from '@/lib/actions/intake';
  import TextField from '@/lib/components/settings/text-field.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  let { token, stamp, onAgain }: { token: string; stamp: string; onAgain: () => void } = $props();

  const form = new FormRunner();
  let sent = $state(false);

  async function onsubmit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    // Read from the page itself: a bot may fill the trap field without telling anybody.
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as Omit<IntakeRequest, 'token' | 'stamp'>;
    sent = Boolean(await form.submit(() => submitIntakeRequest({ ...fields, token, stamp })));
  }
</script>

{#if sent}
  <div class="flex flex-col items-center gap-3 py-8 text-center" role="status">
    <CircleCheckIcon aria-hidden="true" class="size-8 text-emerald-500" />
    <p class="text-base font-medium">{m.settings_int_intake_thanks()}</p>
    <p class="max-w-sm text-sm text-muted-foreground">
      {m.settings_int_intake_thanks_hint()}
    </p>
    <Button variant="outline" size="sm" class="mt-2" onclick={onAgain}>{m.settings_int_intake_again()}</Button>
  </div>
{:else}
  <form {onsubmit} class="flex flex-col gap-5" novalidate>
    <!-- Honeypot: invisible to people, irresistible to form-filling bots. -->
    <div aria-hidden="true" class="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label for="intake-website">{m.settings_int_intake_website()}</label>
      <input id="intake-website" name="website" type="text" tabindex={-1} autocomplete="off" />
    </div>

    <div class="grid gap-5 sm:grid-cols-2">
      <TextField {form} field="name" name="name" label={m.common_name()} maxlength={100} autocomplete="name" />
      <TextField
        {form}
        field="email"
        name="email"
        label={m.settings_int_intake_email()}
        type="email"
        maxlength={200}
        autocomplete="email"
        required
      />
    </div>
    <TextField
      {form}
      field="title"
      name="title"
      label={m.settings_int_intake_summary()}
      maxlength={200}
      placeholder={m.settings_int_intake_summary_placeholder()}
      required
    />
    <TextField
      {form}
      field="description"
      name="description"
      label={m.settings_int_intake_details()}
      hint={m.settings_int_intake_details_hint()}
      multiline
      maxlength={8000}
      rows={6}
    />

    {#if form.error}
      <p
        role="alert"
        class="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        {form.error}
      </p>
    {/if}

    <div>
      <Button type="submit" pending={form.pending}>
        {m.settings_int_intake_send()}
      </Button>
    </div>
  </form>
{/if}
