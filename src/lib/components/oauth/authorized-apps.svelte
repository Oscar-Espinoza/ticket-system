<!--
  Apps the user granted access to (OAuth consents), with Revoke.
-->
<script lang="ts">
  import Next from '@/lib/components/settings/next-step.svelte';
  import { m } from '@/lib/i18n';
  import { untrack } from 'svelte';
  import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
  import { toast } from 'svelte-sonner';

  import { revokeOAuthConsent } from '@/lib/actions/oauth-apps';
  import { relativeTime } from '@/lib/relative-time';
  import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
  } from '@/lib/components/ui/alert-dialog';
  import { Button } from '@/lib/components/ui/button';
  import { EmptyState } from '@/lib/components/ui-icons';
  import { describeScope, safeHref, type AuthorizedAppView } from '@/lib/oauth-model';
  import AppIcon from './app-icon.svelte';

  let { apps: initial }: { apps: AuthorizedAppView[] } = $props();

  // useState(initial): seeded once, then local.
  let apps = $state(untrack(() => initial));
  let revoking = $state<AuthorizedAppView | null>(null);

  async function revoke(app: AuthorizedAppView) {
    const result = await revokeOAuthConsent({ id: app.id });
    if (result.ok) {
      apps = apps.filter((a) => a.id !== app.id);
      toast.success(m.settings_oauth_revoked_toast({ name: app.name }));
    } else toast.error(result.error);
  }
</script>

<section class="flex flex-col gap-4">
  <div>
    <h2 class="text-base font-medium">{m.settings_oauth_authorized_apps()}</h2>
    <p class="mt-1 text-sm text-muted-foreground">
      {m.settings_oauth_authorized_desc()}
    </p>
  </div>

  {#if apps.length === 0}
    <EmptyState
      class="rounded-lg border border-dashed border-border py-10"
      title={m.settings_oauth_none_authorized()}
      description={m.settings_oauth_none_authorized_hint()}
    >
      {#snippet icon()}<ShieldCheckIcon />{/snippet}
      {#snippet action()}<Next href="#connect-ai-heading" label={m.settings_oauth_connect_ai()} />{/snippet}
    </EmptyState>
  {:else}
    <ul class="divide-y divide-border rounded-lg border border-border">
      {#each apps as app (app.id)}
        {@const href = safeHref(app.uri)}
        <li class="flex items-center gap-3 px-3 py-2.5">
          <AppIcon name={app.name} src={app.icon} />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">
              {#if href}
                <a {href} target="_blank" rel="noopener noreferrer nofollow" class="hover:underline">
                  {app.name}
                </a>
              {:else}
                {app.name}
              {/if}
            </p>
            <p
              class="mt-0.5 truncate text-xs text-muted-foreground"
              title={app.scopes.map(describeScope).join('\n')}
            >
              {app.scopes.includes('write')
                ? m.settings_oauth_access_write()
                : app.scopes.includes('read')
                  ? m.settings_oauth_access_read()
                  : m.settings_oauth_access_basic()}{' · '}{m.settings_oauth_authorized_when({
                when: relativeTime(new Date(app.grantedAt)),
              })}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            class="text-destructive hover:text-destructive"
            onclick={() => (revoking = app)}
          >
            {m.settings_oauth_revoke()}
          </Button>
        </li>
      {/each}
    </ul>
  {/if}

  <AlertDialog open={!!revoking} onOpenChange={(open) => !open && (revoking = null)}>
    <AlertDialogContent size="sm">
      <AlertDialogHeader>
        <AlertDialogTitle>{m.settings_oauth_revoke_title({ name: revoking?.name ?? '' })}</AlertDialogTitle>
        <AlertDialogDescription>
          {m.settings_oauth_revoke_desc()}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{m.common_cancel()}</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onclick={() => revoking && revoke(revoking)}>
          {m.settings_oauth_revoke()}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</section>
