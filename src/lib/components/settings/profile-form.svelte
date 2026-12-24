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
  import { Input } from '@/lib/components/ui/input';
  import { Textarea } from '@/lib/components/ui/textarea';
  import { FormRunner } from '@/lib/svelte/action-runner.svelte';
  import Field from './field.svelte';
  import SaveBar from './save-bar.svelte';
  import TimezonePicker from './timezone-picker.svelte';

  let { email, timezones, ...saved }: ProfileFormProps = $props();

  const form = new FormRunner();
  // What is typed, until the saved value changes.
  let name = $derived(saved.name);
  let image = $derived(saved.image);
  let title = $derived(saved.title);
  let bio = $derived(saved.bio);
  let timezone = $derived(saved.timezone);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const done = await form.submit(() => updateProfile({ name, image, title, bio, timezone }));
    if (done) toast.success(m.settings_profile_saved_toast());
  }
</script>

<form onsubmit={save} class="flex flex-col gap-5" novalidate>
  <div class="flex items-center gap-3">
    <Avatar name={name || email} src={image.trim() || null} class="size-10 text-sm" />
    <div class="min-w-0">
      <p class="truncate text-sm font-medium">{name || m.settings_profile_unnamed()}</p>
      <p class="truncate text-xs text-muted-foreground">{email}</p>
    </div>
  </div>

  <Field id="profile-email" label={m.settings_profile_email()} hint={m.settings_profile_email_hint()}>
    <Input id="profile-email" value={email} readonly disabled />
  </Field>

  <Field id="profile-name" label={m.common_name()} error={form.errors.name}>
    <Input
      id="profile-name"
      bind:value={name}
      maxlength={MAX_NAME_LENGTH}
      required
      aria-invalid={!!form.errors.name}
      aria-describedby={form.errors.name ? 'profile-name-error' : undefined}
    />
  </Field>

  <Field
    id="profile-image"
    label={m.settings_profile_avatar_url()}
    hint={m.settings_profile_avatar_hint()}
    error={form.errors.image}
  >
    <Input
      id="profile-image"
      type="url"
      inputmode="url"
      placeholder={'https://…'}
      bind:value={image}
      aria-invalid={!!form.errors.image}
      aria-describedby={form.errors.image ? 'profile-image-error' : undefined}
    />
  </Field>

  <Field id="profile-title" label={m.settings_profile_title()} hint={m.settings_profile_title_hint()} error={form.errors.title}>
    <Input
      id="profile-title"
      bind:value={title}
      maxlength={100}
      aria-invalid={!!form.errors.title}
    />
  </Field>

  <Field id="profile-bio" label={m.settings_profile_bio()} error={form.errors.bio}>
    <Textarea
      id="profile-bio"
      bind:value={bio}
      maxlength={1000}
      rows={3}
      aria-invalid={!!form.errors.bio}
    />
  </Field>

  <Field
    id="profile-timezone"
    label={m.settings_profile_timezone()}
    hint={m.settings_profile_timezone_hint()}
    error={form.errors.timezone}
  >
    <TimezonePicker id="profile-timezone" {timezones} bind:value={timezone} />
  </Field>

  <SaveBar {form} />
</form>
