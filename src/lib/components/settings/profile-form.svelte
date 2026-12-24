<script module lang="ts">
  export interface ProfileFormProps {
    email: string;
    name: string;
    image: string;
    title: string;
    bio: string;
    timezone: string;
    timezones: string[];
  }
</script>

<script lang="ts">
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { updateProfile } from '@/lib/actions/profile';
  import { MAX_NAME_LENGTH } from '@/lib/auth-rules';
  import { Avatar } from '@/lib/components/ui-icons';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import { Draft } from '@/lib/svelte/draft.svelte';
  import Field from './field.svelte';
  import SaveBar from './save-bar.svelte';
  import TextField from './text-field.svelte';
  import TimezonePicker from './timezone-picker.svelte';

  let { email, timezones, ...saved }: ProfileFormProps = $props();

  const form = new FormRunner();
  const name = new Draft(() => saved.name);
  const image = new Draft(() => saved.image);
  const title = new Draft(() => saved.title);
  const bio = new Draft(() => saved.bio);
  const timezone = new Draft(() => saved.timezone);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const done = await form.submit(
      () => updateProfile({
        name: name.value, image: image.value, title: title.value, bio: bio.value, timezone: timezone.value,
      }),
    );
    if (done) toast.success(m.settings_profile_saved_toast());
  }
</script>

<form onsubmit={save} class="flex flex-col gap-5" novalidate>
  <div class="flex items-center gap-3">
    <Avatar name={name.value || email} src={image.value.trim() || null} class="size-10 text-sm" />
    <div class="min-w-0">
      <p class="truncate text-sm font-medium">{name.value || m.settings_profile_unnamed()}</p>
      <p class="truncate text-xs text-muted-foreground">{email}</p>
    </div>
  </div>

  <TextField
    label={m.settings_profile_email()}
    hint={m.settings_profile_email_hint()}
    value={email}
    readonly
    disabled
  />
  <TextField {form} field="name" label={m.common_name()} bind:value={name.value} maxlength={MAX_NAME_LENGTH} required />
  <TextField
    {form}
    field="image"
    label={m.settings_profile_avatar_url()}
    hint={m.settings_profile_avatar_hint()}
    bind:value={image.value}
    type="url"
    inputmode="url"
    placeholder={'https://…'}
  />
  <TextField
    {form}
    field="title"
    label={m.settings_profile_title()}
    hint={m.settings_profile_title_hint()}
    bind:value={title.value}
    maxlength={100}
  />
  <TextField {form} field="bio" label={m.settings_profile_bio()} bind:value={bio.value} multiline maxlength={1000} rows={3} />
  <Field {form} field="timezone" label={m.settings_profile_timezone()} hint={m.settings_profile_timezone_hint()}>
    {#snippet children(control)}
      <TimezonePicker {...control} {timezones} bind:value={timezone.value} />
    {/snippet}
  </Field>

  <SaveBar {form} />
</form>
