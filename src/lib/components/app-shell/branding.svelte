<script lang="ts">
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';
  import Sun from '@lucide/svelte/icons/sun';
  import Moon from '@lucide/svelte/icons/moon';
  import Check from '@lucide/svelte/icons/check';
  import Upload from '@lucide/svelte/icons/upload';
  import Plus from '@lucide/svelte/icons/plus';
  import { m } from '@/lib/i18n';
  import { saveBranding } from '@/lib/actions/workspaces';
  import { defaults, fonts, radii, palette, parseBrand, type Brand } from '@/lib/branding';
  import { Button } from '@/lib/components/ui/button';
  import { PriorityIcon, StatusIcon } from '@/lib/components/ui-icons';
  import { useTheme } from '@/lib/svelte/theme.svelte';
  import type { SidebarWorkspace } from './sidebar-types';
  import BrandMark from './brand-mark.svelte';
  import { rasterLogo } from './logo';

  let { workspace }: { workspace: SidebarWorkspace } = $props();
  const theme = useTheme();
  let draft = $state<Brand>(untrack(() => ({ ...(parseBrand(workspace.branding) ?? defaults) })));
  let failure = $state<string>();
  let busy = $state(false);
  let dark = $derived(theme.resolvedTheme !== 'light');
  let picker: HTMLInputElement;
  const valid = $derived(parseBrand(draft));
  let lastValid = $state(untrack(() => ({ ...draft })));
  $effect(() => { if (valid) lastValid = valid; });
  const preview = $derived(palette(valid ?? lastValid, dark));

  async function upload() {
    const file = picker.files?.[0];
    if (!file) return;
    busy = true;
    try {
      Object.assign(draft, await rasterLogo(file));
    } catch {
      toast.error(m.settings_brand_invalid());
    } finally {
      picker.value = '';
      busy = false;
    }
  }

  async function save() {
    if (!valid || busy) return;
    failure = undefined;
    busy = true;
    try {
      const reset = !valid.name && !valid.image && valid.brand === defaults.brand && valid.neutral === defaults.neutral
        && valid.font === defaults.font && valid.radius === defaults.radius;
      const result = await saveBranding({ workspaceId: workspace.id, branding: reset ? null : valid });
      if (result.ok) toast.success(m.common_saved());
      else failure = result.error;
    } catch {
      failure = m.settings_brand_error();
    } finally {
      busy = false;
    }
  }
</script>

<div class="grid items-start gap-8 xl:grid-cols-[minmax(310px,1fr)_1.15fr] xl:gap-16">
  <form onsubmit={(e) => { e.preventDefault(); void save(); }}>
    <h2 class="font-heading text-2xl font-bold tracking-tight">{m.settings_brand_title()}</h2>
    <p class="mt-2 mb-5 text-[var(--sub)]">{m.settings_brand_desc()}</p>
    <fieldset class="grid min-w-0 gap-4" disabled={busy}>
      <div class="flex flex-wrap items-center gap-2">
        <div class="grid size-14 place-items-center rounded-lg border bg-card"><BrandMark brand={draft} /></div>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" bind:this={picker} onchange={upload} />
        <Button variant="outline" type="button" onclick={() => picker.click()}><Upload />{m.settings_brand_logo()}</Button>
        {#if draft.image}
          <Button variant="ghost" type="button" onclick={() => { delete draft.image; delete draft.plate; }}>{m.settings_brand_reset()}</Button>
        {/if}
      </div>
      <label>{m.settings_brand_name()}
        <input placeholder={workspace.name} maxlength="18" value={draft.name ?? ''} oninput={e => draft.name = e.currentTarget.value.trim() ? e.currentTarget.value : undefined} />
      </label>
      <div class="grid grid-cols-2 gap-3">
        {#each ['brand', 'neutral'] as key (key)}
          {@const field = key === 'brand' ? 'brand' : 'neutral'}
          {@const label = field === 'brand' ? m.settings_brand_brand() : m.settings_brand_neutral()}
          <div>
            {label}
            <div class="mt-2 flex items-center gap-2 rounded-md border bg-card p-2">
              <input type="color" aria-label={label} value={(valid ?? lastValid)[field]} oninput={e => draft[field] = e.currentTarget.value} />
              <input class="min-w-0 flex-1 font-mono text-xs uppercase" aria-label={label + ' HEX'} maxlength="7" pattern={'#[0-9a-fA-F]{6}'} bind:value={draft[field]} required />
            </div>
          </div>
        {/each}
      </div>
      <label>{m.settings_brand_font()}
        <select bind:value={draft.font}>
          {#each fonts as font (font)}<option>{font}</option>{/each}
        </select>
      </label>
      <div>
        {m.settings_brand_radius()}
        <div class="mt-2 flex w-fit rounded-lg border p-1">
          {#each radii as radius (radius)}
            <Button type="button" variant={draft.radius === radius ? 'secondary' : 'ghost'} aria-pressed={draft.radius === radius}
              onclick={() => draft.radius = radius}>{radius} px</Button><!-- i18n-ignore -->
          {/each}
        </div>
      </div>
      {#if !valid}
        {#if ![draft.brand, draft.neutral].every(value => /^#[0-9a-f]{6}$/i.test(value))}
          <div role="alert">
            <p class="text-sm text-destructive">{m.common_fix_color()}</p>
            <Button variant="link" type="button" class="px-0" onclick={() => {
              draft.brand = lastValid.brand;
              draft.neutral = lastValid.neutral;
            }}>{m.common_restore_color()}</Button>
          </div>
        {:else}
          <p role="alert" class="text-sm text-destructive">{m.common_invalid_wordmark()}</p>
        {/if}
      {:else if failure}
        <p role="alert" class="text-sm text-destructive">{failure}</p>
      {/if}
      <div class="mt-2 flex flex-wrap gap-2">
        <Button class="h-9 px-4" type="submit" disabled={!valid}>{failure ? m.common_retry() : m.common_save_changes()}</Button>
        <Button type="button" variant="ghost" onclick={() => draft = { ...defaults }}>{m.settings_brand_restore()}</Button>
      </div>
    </fieldset>
  </form>

  <section style={preview.css} class="rounded-xl border bg-card p-4 font-sans text-foreground sm:p-6">
    <div class="mb-5 flex items-center justify-between">
      <h3 class="text-base font-semibold">{m.settings_brand_preview()}</h3>
      <Button variant="secondary" size="icon" aria-label={dark ? m.editor_shell_light_mode() : m.editor_shell_dark_mode()} onclick={() => dark = !dark}>
        {#if dark}<Sun />{:else}<Moon />{/if}
      </Button>
    </div>
    <div class="rounded-lg border bg-background p-4">
      <div class="flex items-center gap-2 border-b pb-4">
        <BrandMark brand={draft} />
        <strong class="min-w-0 truncate font-heading text-xl tracking-tight">{draft.name || workspace.name}</strong>
        <span class="ml-auto flex shrink-0 items-center gap-1 rounded-md bg-primary px-3 py-2 text-xs font-bold text-primary-foreground">
          <Plus size={16} />{m.issues_new_issue()}
        </span>
      </div>
      <div class="my-4 flex items-center gap-2 font-bold"><StatusIcon type="started" />{m.common_state_type_started()}</div>
      <div class="rounded-lg border bg-card p-4">
        <div class="flex items-center gap-2 font-mono text-xs text-muted-foreground"><PriorityIcon priority="high" />TS-24</div><!-- i18n-ignore -->
        <p class="mt-2 mb-4 text-base font-semibold">{m.settings_brand_example()}</p>
        <span class="rounded-sm bg-accent px-2 py-1 text-xs text-primary">{m.issues_view_board()}</span>
      </div>
    </div>
    <div class="mt-4 flex items-center gap-2" aria-live="polite">
      {#if valid}<Check size={16} class="text-status-done" />{/if}{m.settings_brand_contrast()}
      <span class="ml-auto font-mono">{valid ? preview.ratio.toFixed(2) + ' ∶ 1' : '—'}</span>
    </div>
  </section>
</div>

<style>
  label > :is(input, select) { display:block; margin-top:8px; width:100%; border:1px solid var(--border); border-radius:calc(.65 * var(--radius)); padding:10px; background:var(--background); }
  input[type=color] { width:32px; height:32px; padding:0; cursor:pointer; }
  input[type=color]::-webkit-color-swatch-wrapper { padding:0; }
  input[type=color]::-webkit-color-swatch { border:0; border-radius:4px; }
</style>
