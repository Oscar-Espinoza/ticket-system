<script lang="ts">
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { createWorkflowState, updateWorkflowState } from '@/lib/actions/workflow-states';
  import { m } from '@/lib/i18n';
  import type { StateType, WorkflowState } from '@/lib/issue-model';
  import { DEFAULT_WORKFLOW_STATES } from '@/lib/workflow';
  import NamedColorEditor from '../named-color-editor.svelte';

  let {
    projectId,
    type,
    workflowState,
    onDone,
  }: {
    projectId: string;
    type: StateType;
    /** Absent = adding a new state of `type`. */
    workflowState?: WorkflowState;
    onDone: () => void;
  } = $props();

  const typeColor = (of: StateType) => DEFAULT_WORKFLOW_STATES.find((state) => state.type === of)?.color ?? '#9da1a8';
  const initial = untrack(() => workflowState ?? { color: typeColor(type) });
</script>

<NamedColorEditor
  {initial}
  nameLabel={m.settings_workflow_state_name()}
  colorLabel={m.settings_workflow_state_color()}
  submit={workflowState ? m.common_save() : m.settings_workflow_add_state()}
  maxName={40}
  maxDescription={200}
  save={(values) =>
    workflowState
      ? updateWorkflowState({ projectId, id: workflowState.id, ...values })
      : createWorkflowState({ projectId, type, ...values })}
  onDone={(name) => {
    if (name) {
      toast.success(
        workflowState ? m.settings_workflow_state_updated_toast() : m.settings_workflow_added_toast({ name }),
      );
    }
    onDone();
  }}
/>
