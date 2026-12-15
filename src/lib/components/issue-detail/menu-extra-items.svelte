<!--
  Rendered inside IssueDetail's `…` menu, after the host's own
  Copy link / Copy ID items and before Archive / Move to trash.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import FileTextIcon from '@lucide/svelte/icons/file-text';
  import Link2Icon from '@lucide/svelte/icons/link-2';
  import { goto } from '$app/navigation';
  import { toast } from 'svelte-sonner';

  import { actionErrorText } from '@/lib/action-errors';
  import { createTemplate } from '@/lib/actions/templates';
  import { projectHref } from '@/lib/components/app-shell/routes';
  import type { IssueMutations } from '@/lib/components/issues/use-issue-mutations.svelte';
  import { copyIssueMarkdown, duplicateInput } from '@/lib/components/productivity/issue-actions';
  import { setCachedTemplates, useTemplates } from '@/lib/components/productivity/templates-store.svelte';
  import { useProjectData, useProjectPermission } from '@/lib/components/project/project-data.svelte';
  import { DropdownMenuItem } from '@/lib/components/ui/dropdown-menu';
  import type { IssueRow } from '@/lib/issue-model';

  let { issue, mutations }: { issue: IssueRow; mutations: IssueMutations } = $props();

  const data = useProjectData();
  const canWrite = useProjectPermission('write');
  // Only read here to keep the dialog's cached list fresh after a save.
  const templates = useTemplates(() => issue.projectId, false);

  // The menu (and this component) unmounts on select; the save carries on.
  async function saveAsTemplate() {
    const projectId = issue.projectId;
    const cached = templates.current;
    const result = await createTemplate({
      projectId,
      name: issue.title.slice(0, 60),
      title: issue.title,
      description: issue.description ?? '',
      data: {
        stateId: issue.stateId,
        priority: issue.priority,
        assigneeId: issue.assignee?.id ?? null,
        waitingOnId: issue.waitingOn?.id ?? null,
        labelIds: issue.labels.map((l) => l.id),
        estimate: issue.estimate,
      },
    }).catch(() => null);
    if (!result) {
      toast.error(m.common_save_offline(), {
        action: { label: m.settings_page_templates(), onClick: () => void goto(projectHref(projectId, 'settings/templates')) },
      });
      return;
    }
    if (!result.ok) {
      const denied = result.error === 'Forbidden';
      toast.error(actionErrorText(result.error, m.issues_no_permission()), {
        action: {
          label: denied ? m.common_find_admin() : m.settings_page_templates(),
          onClick: () => void goto(projectHref(projectId, denied ? 'settings/members#roster' : 'settings/templates')),
        },
      });
      return;
    }
    if (cached) setCachedTemplates(projectId, [...cached, result.template]);
    toast.success(m.issues_template_saved({ name: result.template.name }), {
      action: {
        label: m.common_edit(),
        onClick: () => void goto(projectHref(projectId, 'settings/templates')),
      },
    });
  }
</script>

<DropdownMenuItem onSelect={() => void copyIssueMarkdown(issue)}>
  <Link2Icon />
  {m.issues_copy_markdown_link()}
</DropdownMenuItem>
{#if canWrite.current}
  <DropdownMenuItem onSelect={() => mutations.create(duplicateInput(issue, new Set(data.members.map((member) => member.id))))}>
    <CopyIcon />
    {m.issues_duplicate()}
  </DropdownMenuItem>
  <DropdownMenuItem onSelect={() => void saveAsTemplate()}>
    <FileTextIcon />
    {m.issues_save_as_template()}
  </DropdownMenuItem>
{/if}
