<script module lang="ts">
  export const DEFAULT_VALUE = 'default';
</script>

<script lang="ts">
  import SelectMenu from '@/lib/components/select-menu.svelte';
  import { m } from '@/lib/i18n';
  import { StateIcon } from '@/lib/components/ui-icons';
  import { AUTOMATION_OFF } from '@/lib/vcs/automation-state';
  import type { WorkflowState } from '@/lib/issue-model';

  let {
    id,
    value,
    onChange,
    states,
    fallback,
    disabled,
  }: {
    id: string;
    value: string;
    onChange: (value: string) => void;
    states: WorkflowState[];
    fallback: WorkflowState | undefined;
    disabled: boolean;
  } = $props();

  const options = $derived([
    {
      value: DEFAULT_VALUE,
      label: fallback
        ? m.settings_github_default_state({ name: fallback.name })
        : m.settings_github_default_no_match(),
      state: fallback,
    },
    { value: AUTOMATION_OFF, label: m.settings_github_no_action(), state: undefined },
    ...states.map((state, i) => ({ value: state.id, label: state.name, state, separated: i === 0 })),
  ]);
</script>

<SelectMenu {id} class="w-full max-w-xs" {options} {value} {onChange} {disabled}>
  {#snippet option({ value: optionValue, label, state })}
    {#if state}
      <StateIcon {state} size={14} />
      {state.name}
      {#if optionValue === DEFAULT_VALUE}
        <span class="text-muted-foreground">{m.settings_github_default_suffix()}</span>
      {/if}
    {:else}
      {label}
    {/if}
  {/snippet}
</SelectMenu>
