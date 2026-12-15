<script lang="ts">
  import { m } from '@/lib/i18n';
  import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
  import SendIcon from '@lucide/svelte/icons/send';
  import { toast } from 'svelte-sonner';

  import { saveSlackSettings, sendSlackTest } from '@/lib/actions/integrations';
  import Field from '@/lib/components/settings/field.svelte';
  import { Button } from '@/lib/components/ui/button';
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';
  import { Switch } from '@/lib/components/ui/switch';
  import { SLACK_EVENTS, SLACK_URL_PREFIX, type SlackEventKind } from '@/lib/integrations/event-types';

  let {
    projectId,
    url: savedUrl,
    events: savedEvents,
  }: {
    projectId: string;
    /** Saved webhook URL, '' when not connected. */
    url: string;
    events: SlackEventKind[];
  } = $props();

  // svelte-ignore state_referenced_locally
  let connected = $state(Boolean(savedUrl));
  // svelte-ignore state_referenced_locally
  let url = $state(savedUrl);
  // svelte-ignore state_referenced_locally
  let events = $state.raw<SlackEventKind[]>(savedUrl ? savedEvents : SLACK_EVENTS.map((e) => e.kind));
  let error = $state<string>();
  let saving = $state(false);
  let testing = $state(false);

  async function save(nextUrl = url) {
    saving = true;
    try {
      const result = await saveSlackSettings({ projectId, url: nextUrl, events });
      if (!result) throw new Error();
      if (!result.ok) {
        error = result.error;
        return;
      }
      error = undefined;
      connected = result.connected;
      if (!result.connected) url = '';
      toast.success(result.connected ? m.settings_int_slack_saved_toast() : m.settings_int_slack_disconnected_toast());
    } catch {
      error = m.common_error_generic();
    } finally {
      saving = false;
    }
  }

  async function test() {
    testing = true;
    try {
      const result = await sendSlackTest({ projectId });
      if (!result) throw new Error();
      if (result.ok) toast.success(m.settings_int_slack_test_sent_toast());
      else toast.error(result.error);
    } catch {
      error = m.common_error_generic();
    } finally {
      testing = false;
    }
  }

  const postParts = $derived(m.settings_int_slack_post_desc({ link: '\u0000' }).split('\u0000'));

  const toggle = (kind: SlackEventKind, on: boolean) =>
    (events = on ? [...events, kind] : events.filter((k) => k !== kind));
</script>

<section class="flex flex-col gap-5">
  <div>
    <h2 class="text-base font-medium">Slack</h2> <!-- i18n-ignore -->
    <p class="mt-1 text-sm text-muted-foreground">
      {postParts[0]}<a
        href="https://api.slack.com/messaging/webhooks"
        target="_blank"
        rel="noreferrer"
        class="underline underline-offset-2 hover:text-foreground">{m.settings_int_slack_webhook_link()}</a
      >{postParts[1]}
    </p>
  </div>

  <form
    class="flex flex-col gap-5"
    novalidate
    onsubmit={(e) => {
      e.preventDefault();
      void save();
    }}
  >
    <Field id="slack-url" label={m.settings_int_webhook_url()} {error}>
      <Input
        id="slack-url"
        bind:value={() => url, (v) => {
          url = v;
          error = undefined;
        }}
        placeholder={`${SLACK_URL_PREFIX}services/…`}
        autocomplete="off"
        spellcheck={false}
        class="font-mono text-xs"
        aria-invalid={!!error}
        aria-describedby={error ? 'slack-url-error' : undefined}
      />
    </Field>

    <fieldset class="flex flex-col gap-2.5">
      <legend class="mb-2 text-sm font-medium">{m.settings_int_post_when()}</legend>
      {#each SLACK_EVENTS as { kind, label } (kind)}
        <div class="flex items-center gap-3">
          <Switch
            id="slack-{kind}"
            size="sm"
            bind:checked={() => events.includes(kind), (on) => toggle(kind, on)}
          />
          <Label for="slack-{kind}" class="font-normal">{label}</Label>
        </div>
      {/each}
    </fieldset>

    <div class="flex flex-wrap items-center gap-2">
      {#if !url.trim()}<p class="text-xs text-muted-foreground">{m.common_enter_webhook()}</p>{/if}
      <Button type="submit" disabled={saving || !url.trim()}>
        {#if saving}<LoaderCircleIcon class="animate-spin" />{/if}
        {connected ? m.common_save_changes() : m.settings_int_connect_slack()}
      </Button>
      {#if connected}
        <Button type="button" variant="outline" onclick={test} disabled={testing}>
          {#if testing}<LoaderCircleIcon class="animate-spin" />{:else}<SendIcon />{/if}
          {m.settings_int_send_test()}
        </Button>
        <Button
          type="button"
          variant="ghost"
          class="text-muted-foreground"
          onclick={() => save('')}
          disabled={saving}
        >
          {m.settings_int_disconnect()}
        </Button>
      {/if}
    </div>
  </form>
</section>
