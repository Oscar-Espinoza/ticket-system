<!-- Bare state list (type to filter, 1–9 picks the nth state) for dialogs / palette. -->
<script module lang="ts">
  import type { WorkflowState } from '@/lib/issue-model';

  export interface StateOptionsProps {
    /** Current state id; null when mixed (bulk edit). */
    value: string | null;
    onSelect: (stateId: string, state: WorkflowState) => void;
    /** Defaults to the project's states. */
    states?: WorkflowState[];
  }
</script>

<script lang="ts">
  import { StateIcon } from '@/lib/components/ui-icons';
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import { m } from '@/lib/i18n';
  import OptionList from './option-list.svelte';

  let { value, onSelect, states }: StateOptionsProps = $props();

  const project = useProjectData();
  const list = $derived(states ?? project.states);
  const stateOf = (id: string) => list.find((state) => state.id === id)!;
</script>

<OptionList
  {value}
  onSelect={(id) => onSelect(id, stateOf(id))}
  options={list.map((state) => ({ value: state.id, label: state.name }))}
  placeholder={m.issues_status_change_placeholder()}
  empty={m.issues_status_none_found()}
  digitsFrom={1}
>
  {#snippet icon(id)}<StateIcon state={stateOf(id)} size={14} />{/snippet}
</OptionList>
