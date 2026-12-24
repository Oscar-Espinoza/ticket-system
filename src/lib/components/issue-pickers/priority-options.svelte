<script module lang="ts">
  import type { Priority } from '@/lib/issue-model';

  export interface PriorityOptionsProps {
    /** null when mixed (bulk edit). */
    value: Priority | null;
    onSelect: (priority: Priority) => void;
  }
</script>

<script lang="ts">
  import { PriorityIcon } from '@/lib/components/ui-icons';
  import { m } from '@/lib/i18n';
  import { PRIORITY_LABEL } from '@/lib/issue-model';
  import { PRIORITY_MENU_ORDER } from './option-builders';
  import OptionList from './option-list.svelte';

  let props: PriorityOptionsProps = $props();
</script>

<OptionList
  {...props}
  options={PRIORITY_MENU_ORDER.map((priority) => ({ value: priority, label: PRIORITY_LABEL[priority] }))}
  placeholder={m.issues_priority_set_placeholder()}
  empty={m.issues_priority_none_found()}
  digitsFrom={0}
>
  {#snippet icon(priority)}<PriorityIcon {priority} size={14} />{/snippet}
</OptionList>
