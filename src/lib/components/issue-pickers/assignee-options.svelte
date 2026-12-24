<!-- The project's members. -->
<script module lang="ts">
  import type { IssueUser } from '@/lib/issue-model';

  export interface AssigneeOptionsProps {
    /** Current assignee id; null = unassigned; undefined = mixed (bulk edit). */
    value: string | null | undefined;
    onSelect: (userId: string | null, user: IssueUser | null) => void;
    /** Copy for other person fields (waiting on). */
    placeholder?: string;
    noneLabel?: string;
  }
</script>

<script lang="ts">
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import { m } from '@/lib/i18n';
  import MemberOptions from './member-options.svelte';

  let { value, onSelect, placeholder = m.issues_assign_to_placeholder(), noneLabel = m.issues_no_assignee() }: AssigneeOptionsProps =
    $props();

  const data = useProjectData();

  function select(id: string | null) {
    const member = data.members.find((one) => one.id === id);
    onSelect(id, member ? { id: member.id, name: member.name, image: member.image } : null);
  }
</script>

<MemberOptions
  members={data.members}
  viewerId={data.viewer.id}
  {value}
  onSelect={select}
  {placeholder}
  {noneLabel}
  noneKeywords={[m.issues_unassigned_keyword(), m.common_none()]}
/>
