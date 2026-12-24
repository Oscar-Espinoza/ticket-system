<!-- The project's issue labels. -->
<script module lang="ts">
  export interface LabelOptionsProps {
    /** Selected label ids. */
    value: string[];
    /** Full replacement set (maps onto IssuePatch.labelIds). */
    onChange: (labelIds: string[]) => void;
  }
</script>

<script lang="ts">
  import { toast } from 'svelte-sonner';

  import { createLabel } from '@/lib/actions/labels';
  import { useProjectData, useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import { m } from '@/lib/i18n';
  import type { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import LabelList from './label-list.svelte';
  import { LABEL_COLORS } from './picker-utils';

  let props: LabelOptionsProps = $props();

  const data = useProjectData();
  const canCreate = useProjectPermission('write');

  async function create(name: string, request: ActionRunner) {
    const color = LABEL_COLORS[Math.floor(Math.random() * LABEL_COLORS.length)];
    const result = await request.run(() => createLabel({ projectId: data.project.id, name, color }));
    if (result && !result.label) toast.error(m.issues_label_create_failed());
    return result?.label?.id;
  }
</script>

<LabelList {...props} labels={data.labels} canCreate={canCreate.current} onCreate={create} />
