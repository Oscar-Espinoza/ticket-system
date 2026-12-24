<!--
  Project settings › Members: roster with roles for everyone; invitations
  (email + shareable link) for owners and admins.
-->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import InvitePanel from '@/lib/components/invite-panel.svelte';
  import MemberList from '@/lib/components/member-list.svelte';
  import { Separator } from '@/lib/components/ui/separator';
  import PageHeading from '@/lib/components/settings/page-heading.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<PageHeading
  title={m.common_members()}
  tab={m.settings_page_members_title({ name: data.projectName })}
  description={m.settings_page_members_desc()}
/>

{#if data.canInvite}
  <InvitePanel {...data} />
  <Separator class="my-8" />
{/if}

<section id="roster" class="scroll-mt-6">
  <h2 class="mb-3 text-base font-medium">
    {m.settings_page_team_members()} <span class="text-muted-foreground">· {data.roster.length}</span>
  </h2>
  <MemberList members={data.roster} currentUserId={data.currentUserId} projectId={data.projectId} />
</section>
