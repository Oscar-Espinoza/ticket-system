<!-- A list of people, the viewer first, with "nobody" on top. -->
<script module lang="ts">
  import type { IssueUser } from '@/lib/issue-model';

  export interface MemberOptionsProps {
    members: IssueUser[];
    viewerId?: string;
    /** null = nobody; undefined = mixed (bulk edit). */
    value: string | null | undefined;
    onSelect: (userId: string | null) => void;
    placeholder: string;
    noneLabel: string;
    /** More words that find "nobody". */
    noneKeywords?: string[];
  }
</script>

<script lang="ts">
  import UserRoundIcon from '@lucide/svelte/icons/user-round';

  import { Avatar } from '@/lib/components/ui-icons';
  import { m } from '@/lib/i18n';
  import { viewerFirst } from './option-builders';
  import OptionList, { type Option } from './option-list.svelte';

  let { members, viewerId, noneLabel, noneKeywords = [], ...list }: MemberOptionsProps = $props();

  const options = $derived<Option<string | null>[]>([
    { value: null, label: noneLabel, keywords: [noneLabel, ...noneKeywords] },
    ...viewerFirst(members, viewerId).map(({ id, name }) => ({
      value: id,
      label: name,
      keywords: id === viewerId ? [name, 'me'] : [name],
    })),
  ]);
</script>

<OptionList {...list} {options} empty={m.issues_member_none_found()} padded>
  {#snippet icon(id)}
    {@const member = members.find((one) => one.id === id)}
    {#if member}
      <Avatar name={member.name} src={member.image} size={20} />
    {:else}
      <UserRoundIcon class="text-muted-foreground" />
    {/if}
  {/snippet}
  {#snippet end(id)}
    {#if id && id === viewerId}<span class="text-xs text-muted-foreground">{m.issues_you_paren()}</span>{/if}
  {/snippet}
</OptionList>
