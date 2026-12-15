<!-- Switches save as they flip (optimistic; reverted with a toast on failure). -->
<script lang="ts">
  import Setup from '@/lib/components/settings/server-setup.svelte';
  import { untrack, type Snippet } from 'svelte';
  import Send from '@lucide/svelte/icons/send';
  import { toast } from 'svelte-sonner';

  import { m } from '@/lib/i18n';
  import { Button } from '@/lib/components/ui/button';
  import { Label } from '@/lib/components/ui/label';
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/lib/components/ui/select';
  import { Separator } from '@/lib/components/ui/separator';
  import { sendTestEmail, updateNotificationPrefs } from '@/lib/actions/notifications';
  import { updateDeliverySettings } from '@/lib/actions/settings-notifications';
  import {
    isDigestFrequency,
    NOTIFICATION_PREFS,
    prefEnabled,
    type DigestFrequency,
  } from '@/lib/notifications/types';
  import SwitchRow from './switch-row.svelte';

  const DIGEST_LABEL: Record<DigestFrequency, () => string> = {
    off: () => m.editor_prefs_digest_off(),
    daily: () => m.editor_prefs_digest_daily(),
    weekly: () => m.editor_prefs_digest_weekly(),
  };
  const digestItems = $derived(
    (Object.keys(DIGEST_LABEL) as DigestFrequency[]).map((value) => ({
      value,
      label: DIGEST_LABEL[value](),
    })),
  );

  let {
    email,
    mailAvailable,
    emailEnabled: initialEmail,
    digest: initialDigest,
    prefs: initialPrefs,
    pushSection,
  }: {
    email: string;
    mailAvailable: boolean;
    emailEnabled: boolean;
    digest: DigestFrequency;
    prefs: Record<string, boolean>;
    /** Rendered between Email and the per-type toggles (Push settings). */
    pushSection?: Snippet;
  } = $props();

  // useState(initial…): seeded once.
  let emailEnabled = $state(untrack(() => initialEmail));
  let digest = $state<DigestFrequency>(untrack(() => initialDigest));
  let prefs = $state<Record<string, boolean>>(untrack(() => ({ ...initialPrefs })));
  let testing = $state(false);

  async function save(patch: Parameters<typeof updateNotificationPrefs>[0], revert: () => void) {
    const result = await updateNotificationPrefs(patch).catch(() => null);
    if (!result?.ok) {
      revert();
      toast.error(result?.error ?? m.editor_prefs_save_failed());
    }
  }

  function toggleEmail(on: boolean) {
    emailEnabled = on;
    void save({ email: on }, () => (emailEnabled = !on));
  }

  function togglePref(type: string, on: boolean) {
    prefs = { ...prefs, [type]: on };
    void save({ prefs: { [type]: on } }, () => (prefs = { ...prefs, [type]: !on }));
  }

  function changeDigest(value: string) {
    if (!isDigestFrequency(value)) return;
    const previous = digest;
    digest = value;
    void updateDeliverySettings({ digest: value })
      .catch(() => null)
      .then((result) => {
        if (result?.ok) return;
        digest = previous;
        toast.error(result?.error ?? m.editor_prefs_save_failed());
      });
  }

  async function test() {
    testing = true;
    try {
      const result = await sendTestEmail().catch(() => null);
      if (!result?.ok) toast.error(result?.error ?? m.editor_prefs_test_failed());
      else if (result.delivered) toast.success(m.editor_prefs_test_sent({ email }));
      else
        toast.warning(m.editor_prefs_not_configured(), {
          description: m.editor_prefs_not_configured_body(),
        });
    } finally {
      testing = false;
    }
  }
</script>

<div class="flex flex-col gap-10">
  <section id="email-delivery" class="scroll-mt-5">
    <h2 class="mb-1 text-base font-medium">{m.editor_prefs_email()}</h2>
    {#if !mailAvailable}
      <p class="text-sm text-muted-foreground">{m.common_email_off()}</p>
      <Setup topic="email" />
    {:else}
      <p class="mb-4 text-sm text-muted-foreground">
        {m.editor_prefs_email_intro({ email })}
      </p>
      <SwitchRow
        id="notify-email"
        label={m.editor_prefs_email_me()}
        description={m.editor_prefs_email_me_body()}
        checked={emailEnabled}
        onChange={toggleEmail}
      />
      <div class="mt-4 flex items-center gap-4">
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <Label for="notify-digest">{m.editor_prefs_digest()}</Label>
          <p class="text-xs text-muted-foreground">
            {m.editor_prefs_digest_body()}
          </p>
        </div>
        <Select
          items={digestItems}
          bind:value={() => digest, changeDigest}
          disabled={!emailEnabled}
        >
          <SelectTrigger id="notify-digest" size="sm" class="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {#each digestItems as item (item.value)}
              <SelectItem value={item.value}>{item.label}</SelectItem>
            {/each}
          </SelectContent>
        </Select>
      </div>
      {#if !emailEnabled}
        <Button variant="link" type="button" class="px-0" onclick={() => toggleEmail(true)}>{m.common_enable_digest()}</Button>
      {/if}
      <Button variant="outline" size="sm" class="mt-4" onclick={test} disabled={testing}>
        <Send />
        {testing ? m.editor_prefs_sending() : m.editor_prefs_send_test()}
      </Button>
    {/if}
  </section>

  <Separator />

  {#if pushSection}
    <section>
      <h2 class="mb-1 text-base font-medium">{m.editor_prefs_push()}</h2>
      <p class="mb-4 text-sm text-muted-foreground">
        {m.editor_prefs_push_body()}
      </p>
      {@render pushSection()}
    </section>
    <Separator />
  {/if}

  <section>
    <h2 class="mb-1 text-base font-medium">{m.editor_prefs_notify_when()}</h2>
    <p class="mb-4 text-sm text-muted-foreground">
      {m.editor_prefs_notify_when_body()}
    </p>
    <div class="flex flex-col divide-y divide-border rounded-lg border border-border">
      {#each NOTIFICATION_PREFS as pref (pref.type)}
        <SwitchRow
          id="notify-{pref.type}"
          label={pref.label}
          description={pref.description}
          checked={prefEnabled(prefs, pref.type)}
          onChange={(on) => togglePref(pref.type, on)}
          class="px-4 py-3"
        />
      {/each}
    </div>
  </section>
</div>
