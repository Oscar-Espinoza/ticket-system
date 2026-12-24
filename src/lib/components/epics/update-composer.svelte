<!-- Health toggle + markdown body, ⌘Enter to post. -->
<script lang="ts">
  import { MarkdownEditor } from '@/lib/components/editor';
  import { m } from '@/lib/i18n';
  import { toast } from 'svelte-sonner';

  import { postEpicUpdate } from '@/lib/actions/epics';
  import { Button } from '@/lib/components/ui/button';
  import ChoiceToggle from '@/lib/components/choice-toggle.svelte';
  import {
    HEALTHS,
    HEALTH_LABEL,
    UPDATE_BODY_MAX,
    type Health,
  } from '@/lib/epic-model';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import HealthDot from './health-dot.svelte';

  let {
    projectId,
    epicId,
    initialHealth,
  }: {
    projectId: string;
    epicId: string;
    initialHealth: Health;
  } = $props();

  // useState(initialHealth): only the first value counts.
  // svelte-ignore state_referenced_locally
  let health = $state<Health>(initialHealth);
  let body = $state('');
  const request = new ActionRunner();

  async function submit() {
    if (!body.trim() || request.pending) return;
    const done = await request.run(() => postEpicUpdate({ projectId, epicId, health, body }));
    if (!done) return;
    body = '';
    toast.success(m.projects_update_posted());
  }
</script>

<form
  class="flex flex-col gap-2 rounded-md border border-border p-3"
  onsubmit={(event) => {
    event.preventDefault();
    void submit();
  }}
>
  <ChoiceToggle
    label={m.projects_health()}
    options={HEALTHS.map((h) => ({ value: h, label: HEALTH_LABEL[h] }))}
    value={health}
    onChange={(next) => (health = next)}
  >
    {#snippet option({ value, label })}<HealthDot health={value} />{label}{/snippet}
  </ChoiceToggle>
  <MarkdownEditor
    aria-label={m.projects_update()}
    value={body}
    onChange={(next) => (body = next)}
    onSubmit={submit}
    placeholder={m.projects_update_placeholder()}
    maxLength={UPDATE_BODY_MAX}
  />
  <div class="flex items-center gap-2">
    <span class="text-xs text-muted-foreground">{m.projects_update_shortcut()}</span>
    <Button type="submit" size="sm" class="ml-auto" disabled={!body.trim() || request.pending}>
      {m.projects_post_update()}
    </Button>
  </div>
</form>
