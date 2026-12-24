<!-- The intake form itself: form state + pending. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';

  import { submitIntakeRequest, type IntakeField, type IntakeRequest } from '@/lib/actions/intake';
  import Field from '@/lib/components/settings/field.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { Input } from '@/lib/components/ui/input';
  import { Textarea } from '@/lib/components/ui/textarea';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';

  let { token, stamp, onAgain }: { token: string; stamp: string; onAgain: () => void } = $props();

  const form = new FormRunner();
  let sent = $state(false);
  const errors = $derived(form.errors);

  async function onsubmit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    // Read from the page itself: a bot may fill the trap field without telling anybody.
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as Omit<IntakeRequest, 'token' | 'stamp'>;
    sent = Boolean(await form.submit(() => submitIntakeRequest({ ...fields, token, stamp })));
  }

  const describedBy = (field: IntakeField) => (errors[field] ? `intake-${field}-error` : undefined);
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
      <Field id="intake-name" label={m.common_name()} error={errors.name}>
        <Input
          id="intake-name"
          name="name"
          maxlength={100}
          autocomplete="name"
          aria-invalid={!!errors.name}
          aria-describedby={describedBy('name')}
        />
      </Field>
      <Field id="intake-email" label={m.settings_int_intake_email()} error={errors.email}>
        <Input
          id="intake-email"
          name="email"
          type="email"
          maxlength={200}
          autocomplete="email"
          required
          aria-invalid={!!errors.email}
          aria-describedby={describedBy('email')}
        />
      </Field>
    </div>
    <Field id="intake-title" label={m.settings_int_intake_summary()} error={errors.title}>
      <Input
        id="intake-title"
        name="title"
        maxlength={200}
        placeholder={m.settings_int_intake_summary_placeholder()}
        required
        aria-invalid={!!errors.title}
        aria-describedby={describedBy('title')}
      />
    </Field>
    <Field
      id="intake-description"
      label={m.settings_int_intake_details()}
      hint={m.settings_int_intake_details_hint()}
      error={errors.description}
    >
      <Textarea
        id="intake-description"
        name="description"
        maxlength={8000}
        rows={6}
        aria-invalid={!!errors.description}
        aria-describedby={describedBy('description')}
      />
    </Field>

    {#if errors.form}
      <p
        role="alert"
        class="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
      >
        {errors.form}
      </p>
    {/if}

    <div>
      <Button type="submit" pending={form.pending}>
        {m.settings_int_intake_send()}
      </Button>
    </div>
  </form>
{/if}
