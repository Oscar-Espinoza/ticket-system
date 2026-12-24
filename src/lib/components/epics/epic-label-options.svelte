<!-- The project's epic labels. -->
<script module lang="ts">
  import type { EpicLabelRow } from '@/lib/epic-model';

  export interface EpicLabelOptionsProps {
    projectId: string;
    labels: EpicLabelRow[];
    value: string[];
    /** Full replacement set. */
    onChange: (labelIds: string[]) => void;
    canCreate: boolean;
  }
</script>

<script lang="ts">
  import { toast } from 'svelte-sonner';

  import { createEpicLabel } from '@/lib/actions/epic-labels';
  import LabelList from '@/lib/components/issue-pickers/label-list.svelte';
  import { EPIC_COLORS } from '@/lib/epic-model';
  import { m } from '@/lib/i18n';
  import type { ActionRunner } from '@/lib/svelte/action-runner.svelte';

  let { projectId, labels, ...list }: EpicLabelOptionsProps = $props();

  // Created here but not yet in the (revalidating) props.
  let created = $state.raw<EpicLabelRow[]>([]);
  const all = $derived([...labels, ...created.filter((c) => !labels.some((l) => l.id === c.id))]);

  async function create(name: string, request: ActionRunner) {
    const color = EPIC_COLORS[Math.floor(Math.random() * EPIC_COLORS.length)];
    const result = await request.run(() => createEpicLabel({ projectId, name, color }));
    if (result?.label) created = [...created, result.label];
    else if (result) toast.error(m.issues_label_create_failed());
    return result?.label?.id;
  }
</script>

<LabelList {...list} labels={all} onCreate={create} />
