<!--
  Two-pane inbox. State is local and optimistic (server actions confirm in the
  background); a refresh — or any fresh server load — re-seeds it.
-->
<script lang="ts">
  import Next from '@/lib/components/settings/next-step.svelte';
  import { m } from '@/lib/i18n';
  import { goto } from '$app/navigation';
  import Archive from '@lucide/svelte/icons/archive';
  import CheckCheck from '@lucide/svelte/icons/check-check';
  import InboxIcon from '@lucide/svelte/icons/inbox';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import { toast } from 'svelte-sonner';

  import { Button } from '@/lib/components/ui/button';
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from '@/lib/components/ui/dropdown-menu';
  import { ToggleGroup, ToggleGroupItem } from '@/lib/components/ui/toggle-group';
  import { EmptyState } from '@/lib/components/ui-icons';
  import { relativeTime } from '@/lib/relative-time';
  import {
    archiveNotifications,
    archiveReadNotifications,
    markAllNotificationsRead,
    markNotificationsRead,
    snoozeNotifications,
  } from '@/lib/actions/notifications';
  import type { ActionResult } from '@/lib/server/action-kit';
  import { registerHotkeys } from '@/lib/svelte/hotkeys.svelte';
  import { refreshAfterWrite } from '@/lib/svelte/refresh.svelte';
  import type { IssueRow } from '@/lib/issue-model';
  import { issuePath } from '@/lib/issue-links';
  import type { InboxNotification } from '@/lib/notifications/inbox';
  import { INBOX_CHANGED_EVENT } from '@/lib/notifications/types';
  import { cn } from '@/lib/utils';
  import { formatWhen } from '@/lib/components/inbox/when-options';
  import InboxDetail from './inbox-detail.svelte';
  import { byNewest, groupNotifications, type InboxGroup } from './inbox-groups';
  import NotificationGlyph, { notificationSentence } from './notification-glyph.svelte';

  type Filter = 'all' | 'unread';

  let {
    notifications,
    issues,
  }: {
    notifications: InboxNotification[];
    issues: IssueRow[];
  } = $props();

  // Local optimistic copy, re-seeded whenever the server list changes.
  let items = $derived(notifications);
  let filter = $state<Filter>('all');
  let selectedKey = $state<string | null>(null);
  const rowRefs = new Map<string, HTMLButtonElement>();

  const issueById = $derived(new Map(issues.map((issue) => [issue.id, issue])));
  const groups = $derived(groupNotifications(items));
  // The open group stays listed under "Unread" after opening marks it read.
  const visible = $derived(
    filter === 'unread' ? groups.filter((g) => g.unread || g.key === selectedKey) : groups,
  );
  const selected = $derived(visible.find((g) => g.key === selectedKey) ?? null);
  const issueOf = (group: InboxGroup) =>
    group.ticketId ? (issueById.get(group.ticketId) ?? null) : null;
  const unreadCount = $derived(groups.filter((g) => g.unread).length);

  function reportFailure(message: string) {
    toast.error(message, {
      action: { label: m.common_inbox_reload(), onClick: () => void refreshAfterWrite() },
    });
    void refreshAfterWrite();
  }

  async function run(action: () => Promise<ActionResult>) {
    const result = await action().catch(() => ({ ok: false as const, error: m.editor_inbox_something_wrong() }));
    if (!result.ok) {
      reportFailure(result.error);
    }
    window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
  }

  function setRead(group: InboxGroup, read: boolean) {
    const ids = group.items.filter((n) => !n.readAt === read).map((n) => n.id);
    if (ids.length === 0) return;
    const readAt = read ? new Date() : null;
    const changed = new Set(ids);
    items = items.map((n) => (changed.has(n.id) ? { ...n, readAt } : n));
    void run(() => markNotificationsRead({ ids, read }));
  }

  function select(group: InboxGroup | null, focus = false) {
    selectedKey = group?.key ?? null;
    if (!group) return;
    if (group.unread) setRead(group, true);
    if (focus) {
      const row = rowRefs.get(group.key);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Drop a group from the list and open its neighbour (archive / snooze). */
  function removeGroup(group: InboxGroup) {
    const index = visible.findIndex((g) => g.key === group.key);
    const next = visible[index + 1] ?? visible[index - 1] ?? null;
    const ids = new Set(group.items.map((n) => n.id));
    const wasSelected = selectedKey === group.key;
    items = items.filter((n) => !ids.has(n.id));
    if (wasSelected) select(next, true);
  }

  function restoreGroup(restored: InboxNotification[]) {
    const present = new Set(items.map((n) => n.id));
    items = [...items, ...restored.filter((n) => !present.has(n.id))].sort(byNewest);
  }

  function archive(group: InboxGroup) {
    const ids = group.items.map((n) => n.id);
    removeGroup(group);
    void run(() => archiveNotifications({ ids, archived: true }));
    toast(m.editor_inbox_archived(), {
      action: {
        label: m.editor_inbox_undo(),
        onClick: () => {
          restoreGroup(group.items);
          void run(() => archiveNotifications({ ids, archived: false }));
        },
      },
    });
  }

  function snooze(group: InboxGroup, until: Date) {
    const ids = group.items.map((n) => n.id);
    removeGroup(group);
    void run(() => snoozeNotifications({ ids, until: until.toISOString() }));
    toast(m.editor_inbox_snoozed_until({ when: formatWhen(until) }), {
      action: {
        label: m.editor_inbox_undo(),
        onClick: () => {
          // The snooze already marked them unread on the server.
          restoreGroup(group.items.map((n) => ({ ...n, readAt: null })));
          void run(() => snoozeNotifications({ ids, until: null }));
        },
      },
    });
  }

  function markAllRead() {
    const readAt = new Date();
    items = items.map((n) => (n.readAt ? n : { ...n, readAt }));
    void run(markAllNotificationsRead);
  }

  function archiveAllRead() {
    const remaining = items.filter((n) => !n.readAt);
    if (remaining.length === items.length) {
      toast(m.editor_inbox_nothing_read());
      return;
    }
    items = remaining;
    if (selectedKey && !remaining.some((n) => (n.ticketId ?? n.id) === selectedKey)) {
      selectedKey = null;
    }
    void (async () => {
      const result = await archiveReadNotifications().catch(() => null);
      if (!result?.ok) {
        reportFailure(result?.error ?? m.editor_inbox_something_wrong());
      } else {
        toast(m.editor_inbox_archived_read({ count: result.count }));
      }
    })();
  }

  // Hotkeys — handlers read the latest state when they fire (useEffectEvent).
  function move(delta: 1 | -1) {
    if (visible.length === 0) return;
    const index = visible.findIndex((g) => g.key === selectedKey);
    const next =
      index === -1
        ? delta === 1
          ? 0
          : visible.length - 1
        : Math.min(visible.length - 1, Math.max(0, index + delta));
    select(visible[next], true);
  }

  $effect(() =>
    registerHotkeys([
      { key: 'j', scope: 'Inbox', description: m.editor_inbox_hk_next(), handler: () => move(1) },
      { key: 'k', scope: 'Inbox', description: m.editor_inbox_hk_prev(), handler: () => move(-1) },
      {
        key: 'Enter',
        scope: 'Inbox',
        description: m.editor_inbox_hk_open(),
        // Only from a row (or nothing focused) — Enter on a toolbar button keeps its own meaning.
        when: (event) =>
          event.target === document.body ||
          (event.target instanceof HTMLElement && event.target.hasAttribute('data-inbox-row')),
        handler: () => {
          const issue = selected && issueOf(selected);
          if (issue) void goto(issuePath(issue.projectId, issue.key));
        },
      },
      {
        key: 'u',
        scope: 'Inbox',
        description: m.editor_inbox_hk_toggle_read(),
        handler: () => {
          if (selected) setRead(selected, selected.unread);
        },
      },
      {
        key: 'e',
        scope: 'Inbox',
        description: m.editor_inbox_hk_archive(),
        handler: () => {
          if (selected) archive(selected);
        },
      },
    ]),
  );

  const rowRef = (key: string) => (el: HTMLButtonElement) => {
    rowRefs.set(key, el);
    return () => {
      if (rowRefs.get(key) === el) rowRefs.delete(key);
    };
  };
</script>

{#snippet inboxRow(group: InboxGroup, issue: IssueRow | null, active: boolean)}
  {@const latest = group.latest}
  {@const key = issue?.key ?? latest.data.key}
  {@const title = issue?.title ?? latest.data.title ?? m.editor_inbox_notification()}
  <button
    {@attach rowRef(group.key)}
    type="button"
    data-inbox-row={group.key}
    aria-current={active ? 'true' : undefined}
    onclick={() => select(group)}
    class={cn(
      'flex w-full items-center gap-3 rounded-lg px-3 py-4 text-left outline-none transition-colors',
      'focus-visible:ring-3 focus-visible:ring-ring/50',
      active ? 'bg-accent' : 'hover:bg-accent/50',
    )}
  >
    <span
      aria-label={group.unread ? m.editor_inbox_unread() : undefined}
      class={cn('size-1.5 shrink-0 rounded-full', group.unread ? 'bg-primary' : 'bg-transparent')}
    ></span>
    <NotificationGlyph notification={latest} />
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span class="flex min-w-0 items-baseline gap-1.5 text-sm">
        {#if key}<span class="shrink-0 font-mono text-xs text-muted-foreground">{key}</span>{/if}
        <span class={cn('truncate', group.unread && 'font-medium')}>{title}</span>
      </span>
      <span class="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <span class="truncate">
          {notificationSentence(latest)}{group.items.length > 1 ? ` · +${group.items.length - 1}` : ''}
        </span>
        <span class="ml-auto shrink-0 tabular-nums">{relativeTime(latest.at)}</span>
      </span>
    </span>
  </button>
{/snippet}

{#snippet inboxIcon()}<InboxIcon />{/snippet}

<div class="mb-6 flex items-center gap-3">
  <h1>{m.common_inbox()}</h1>
  <span class="rounded-md bg-accent px-2 py-1 text-primary">{unreadCount}</span>
  {#if unreadCount > 0}
    <Button variant="outline" class="ml-auto" onclick={markAllRead}>
      <CheckCheck />{m.editor_inbox_mark_all_read()}
    </Button>
  {/if}
</div>
<div class="flex h-[calc(100dvh-174px)] min-h-80 overflow-hidden rounded-xl border md:h-[calc(100dvh-218px)]">
  <section
    aria-label={m.editor_inbox_notifications()}
    class={cn(
      'flex w-full min-w-0 flex-col border-border md:w-[36%] md:shrink-0 md:border-r',
      selected && 'hidden md:flex',
    )}
  >
    <div class="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">

      <ToggleGroup
        type="single"
        size="sm"
        spacing={0}
        bind:value={() => filter, (value) => value && (filter = value as Filter)}
        aria-label={m.editor_inbox_filter()}
        class="ml-2"
      >
        <ToggleGroupItem value="all" class="h-6 px-2 text-xs">{m.editor_inbox_all()}</ToggleGroupItem>
        <ToggleGroupItem value="unread" class="h-6 px-2 text-xs">
          {m.editor_inbox_unread()}{#if unreadCount > 0}<span class="tabular-nums text-muted-foreground">{unreadCount}</span>{/if}
        </ToggleGroupItem>
      </ToggleGroup>
      {#if groups.length}
        <DropdownMenu>
          <DropdownMenuTrigger>
            {#snippet child({ props })}
              <Button {...props} variant="ghost" size="icon-sm" class="ml-auto" aria-label={m.editor_inbox_actions()}>
                <Ellipsis />
              </Button>
            {/snippet}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-52">
            {#if unreadCount > 0}
            <DropdownMenuItem onSelect={markAllRead}>
              <CheckCheck />
              {m.editor_inbox_mark_all_read()}
            </DropdownMenuItem>
            {/if}
            {#if items.some((item) => item.readAt)}
            <DropdownMenuItem onSelect={archiveAllRead}>
              <Archive />
              {m.editor_inbox_archive_all_read()}
            </DropdownMenuItem>
            {/if}
          </DropdownMenuContent>
        </DropdownMenu>
      {/if}
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto">
      {#if visible.length === 0}
        <EmptyState
          icon={inboxIcon}
          title={filter === 'unread' ? m.editor_inbox_empty_unread() : m.editor_inbox_empty()}
          description={filter === 'unread'
            ? m.editor_inbox_caught_up()
            : m.editor_inbox_empty_body()}
          class="py-24"
        >
          {#snippet action()}
            {#if filter === 'unread' && groups.length}
              <Button variant="outline" onclick={() => filter = 'all'}>{m.common_view_all()}</Button>
            {:else}
              <Next href="/dashboard/settings/notifications" label={m.common_notifications_settings()} />
            {/if}
          {/snippet}
        </EmptyState>
      {:else}
        <ul class="flex flex-col gap-1 p-2">
          {#each visible as group (group.key)}
            <li>{@render inboxRow(group, issueOf(group), group.key === selectedKey)}</li>
          {/each}
        </ul>
      {/if}
    </div>
  </section>

  <section
    aria-label={m.editor_inbox_details()}
    class={cn('min-w-0 flex-1 overflow-y-auto', !selected && 'hidden md:block')}
  >
    {#if selected}
      {#key selected.key}
        <InboxDetail
          group={selected}
          issue={issueOf(selected)}
          onToggleRead={() => selected && setRead(selected, selected.unread)}
          onArchive={() => selected && archive(selected)}
          onSnooze={(until) => selected && snooze(selected, until)}
          onBack={() => (selectedKey = null)}
        />
      {/key}
    {:else if visible.length > 0}
      <EmptyState
        icon={inboxIcon}
        title={m.editor_inbox_none_selected()}
        description={m.editor_inbox_none_selected_body()}
        class="h-full"
      >
        {#snippet action()}
          <Button variant="outline" onclick={() => select(visible[0], true)}>{m.common_open_first()}</Button>
        {/snippet}
      </EmptyState>
    {/if}
  </section>
</div>
