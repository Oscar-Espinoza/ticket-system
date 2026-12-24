<script lang="ts">
  import { m } from '@/lib/i18n';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';

  import { Button } from '@/lib/components/ui/button';
  import { Input } from '@/lib/components/ui/input';
  import { Label } from '@/lib/components/ui/label';

  let {
    provider,
    help,
    helpLink,
    helpHref,
    pending,
    onSubmit,
  }: {
    provider: string;
    help: string;
    helpLink: string;
    helpHref: string;
    pending: boolean;
    onSubmit: (token: string) => void;
  } = $props();

  const id = $props.id();
  let token = $state('');
</script>

<form
  class="flex flex-col gap-3"
  onsubmit={(event) => {
    event.preventDefault();
    if (token.trim()) onSubmit(token.trim());
  }}
>
  <div class="flex flex-wrap items-end gap-3">
    <div class="flex min-w-64 flex-1 flex-col gap-1.5">
      <Label for={id}>{m.auth_import_token_label({ provider })}</Label>
      <Input {id} type="password" autocomplete="off" bind:value={token} disabled={pending} />
    </div>
    <Button type="submit" variant="outline" {pending} disabled={!token.trim()}>
      {#if !pending}<KeyRoundIcon />{/if}
      {m.common_continue()}
    </Button>
  </div>
  <p class="text-xs text-muted-foreground">
    {help}
    <a href={helpHref} target="_blank" rel="noreferrer" class="underline underline-offset-2">{helpLink}</a>.
    {m.auth_import_token_note()}
  </p>
</form>
