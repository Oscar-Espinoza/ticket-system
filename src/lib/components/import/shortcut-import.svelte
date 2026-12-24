<!-- Shortcut to issues: a workflow or a project. Sub-task stories follow their parent. -->
<script lang="ts">
  import { fetchShortcutStoriesAction, listShortcutSourcesAction } from '@/lib/actions/import';
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { Label } from '@/lib/components/ui/label';
  import { m } from '@/lib/i18n';
  import type { ShortcutOption } from '@/lib/import/shortcut';
  import type { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import TokenImport from './token-import.svelte';

  let { projectId }: { projectId: string } = $props();

  const optionsOf = (kind: 'workflow' | 'project', group: string, list: ShortcutOption[]) =>
    list.map(({ id, name }) => ({ value: `${kind}:${id}`, label: name, group, kind, id }));

  let sources = $state.raw<ReturnType<typeof optionsOf>>([]);
  let source = $state('');
  const chosen = $derived(sources.find((option) => option.value === source));

  async function connect(token: string, request: ActionRunner) {
    const result = await request.run(() => listShortcutSourcesAction({ projectId, token }));
    if (!result) return;
    sources = [
      ...optionsOf('workflow', m.auth_import_workflows(), result.workflows),
      ...optionsOf('project', m.auth_import_projects(), result.projects),
    ];
    if (result.workflows.length === 1 && !result.projects.length) source = sources[0].value;
    return result;
  }

  const fetchStories = (token: string, includeCompleted: boolean) => {
    const { kind, id } = chosen!;
    return fetchShortcutStoriesAction({ projectId, token, source: { kind, id }, includeCompleted });
  };
</script>

<TokenImport
  {projectId}
  provider="Shortcut"
  help={m.auth_import_shortcut_help()}
  helpLink={m.auth_import_shortcut_help_link()}
  helpHref="https://app.shortcut.com/settings/account/api-tokens"
  {connect}
  source={chosen ? chosen.label || m.auth_import_this_source() : null}
  fetch={fetchStories}
  fetchLabel={m.auth_import_fetch_stories()}
  noun="story"
>
  {#snippet children({ request, changed })}
    <div class="flex min-w-48 flex-col gap-1.5">
      <Label>{m.auth_import_import_from()}</Label>
      <SelectMenu
        class="w-64"
        options={sources}
        value={source}
        onChange={(next) => {
          source = next;
          changed();
        }}
        disabled={request.pending}
        placeholder={m.auth_import_pick_source()}
      />
    </div>
  {/snippet}
</TokenImport>
