<!-- Member picker (epic lead, initiative / customer owner). Takes the member list as a prop
     so it also works outside a project (initiatives). -->
<script lang="ts">
  import ListPicker, { type ListPickerProps } from '@/lib/components/issue-pickers/list-picker.svelte';
  import MemberOptions, { type MemberOptionsProps } from '@/lib/components/issue-pickers/member-options.svelte';
  import { m } from '@/lib/i18n';

  let {
    placeholder = m.projects_set_lead(),
    noneLabel = m.projects_no_lead(),
    open = $bindable(),
    ...props
  }: ListPickerProps<Omit<MemberOptionsProps, 'placeholder' | 'noneLabel'>> &
    Partial<Pick<MemberOptionsProps, 'placeholder' | 'noneLabel'>> = $props();
</script>

<ListPicker {...props} {placeholder} {noneLabel} bind:open of={MemberOptions} class="w-60" />
