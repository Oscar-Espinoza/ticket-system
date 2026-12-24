<!--
  The importers that read from another service with a personal token (Asana, Shortcut):
  token, then what to import (`children`), then a preview and the shared chunked import.
  The token lives in this component only: it is sent with each call and never stored.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  import { Button } from '@/lib/components/ui/button';
  import type { ExternalFetchResult } from '@/lib/import/external';
  import { ActionRunner, type ActionFailure } from '@/lib/svelte/action-runner.svelte';
  import FetchedPreview from './fetched-preview.svelte';
  import ImportRun from './import-run.svelte';
  import { useImportRunner } from './import-runner.svelte';
  import IncludeCompleted from './include-completed.svelte';
  import TokenForm from './token-form.svelte';

  let {
    projectId,
    provider,
    help,
    helpLink,
    helpHref,
    connect,
    source,
    fetch,
    fetchLabel,
    noun,
    children,
  }: {
    projectId: string;
    provider: string;
    help: string;
    helpLink: string;
    helpHref: string;
    /** Checks the token by loading what can be imported with it; undefined when it was refused. */
    connect: (token: string, request: ActionRunner) => Promise<unknown>;
    /** Name of what will be imported; null until it is chosen. */
    source: string | null;
    fetch: (
      token: string,
      includeCompleted: boolean,
    ) => Promise<({ ok: true } & ExternalFetchResult) | ActionFailure>;
    fetchLabel: string;
    noun: 'task' | 'story';
    /** Fields to choose the source; call `changed` when it changes, so an old preview goes away. */
    children: Snippet<[{ token: string; request: ActionRunner; changed: () => void }]>;
  } = $props();

  let token = $state<string | null>(null);
  let includeCompleted = $state(false);
  let fetched = $state.raw<ExternalFetchResult | null>(null);
  const request = new ActionRunner();
  const runner = useImportRunner(() => projectId);
  const changed = () => (fetched = null);

  async function submitToken(value: string) {
    if (await connect(value, request)) token = value;
  }

  async function preview(withToken: string) {
    const result = await request.run(() => fetch(withToken, includeCompleted));
    if (result) fetched = result;
  }
</script>

<ImportRun {projectId} {runner} onReset={changed}>
  {#if token === null}
    <TokenForm {provider} {help} {helpLink} {helpHref} pending={request.pending} onSubmit={submitToken} />
  {:else}
    {@const known = token}
    <div class="flex flex-col gap-6">
      <div class="flex flex-wrap items-end gap-4">
        {@render children({ token: known, request, changed })}
        <IncludeCompleted
          checked={includeCompleted}
          onChange={(checked) => {
            includeCompleted = checked;
            changed();
          }}
          disabled={request.pending}
        />
        <Button variant="outline" pending={request.pending} disabled={source === null} onclick={() => preview(known)}>
          {fetchLabel}
        </Button>
      </div>
      {#if fetched && source !== null}
        {@const { records } = fetched}
        <FetchedPreview
          {fetched}
          {noun}
          sourceName={source}
          {includeCompleted}
          onImport={() => void runner.run(records)}
        />
      {/if}
    </div>
  {/if}
</ImportRun>
