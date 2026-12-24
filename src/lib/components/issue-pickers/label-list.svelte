<!-- Labels to switch on and off; the list stays open. Offers to create what was typed when nothing has that name. -->
<script lang="ts">
  import PlusIcon from '@lucide/svelte/icons/plus';

  import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/lib/components/ui/command';
  import { m } from '@/lib/i18n';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import { keywordFilter } from './picker-utils';

  let {
    labels,
    value,
    onChange,
    onCreate,
    canCreate,
  }: {
    labels: { id: string; name: string; color: string }[];
    value: string[];
    /** Full replacement set. */
    onChange: (labelIds: string[]) => void;
    /** Makes the label and gives its id back, or nothing when it failed. */
    onCreate: (name: string, request: ActionRunner) => Promise<string | undefined>;
    canCreate: boolean;
  } = $props();

  let search = $state('');
  const request = new ActionRunner();
  const selected = $derived(new Set(value));
  const name = $derived(search.trim());
  const exact = $derived(labels.some((label) => label.name.toLowerCase() === name.toLowerCase()));

  const toggle = (id: string) => onChange(selected.has(id) ? value.filter((one) => one !== id) : [...value, id]);

  async function create() {
    const id = await onCreate(name, request);
    if (!id) return;
    search = '';
    onChange([...value, id]);
  }
</script>

<Command filter={keywordFilter}>
  <CommandInput bind:value={search} placeholder={m.issues_labels_add_placeholder()} />
  <CommandList>
    <CommandEmpty>{canCreate ? m.issues_labels_type_to_create() : m.issues_labels_none_found()}</CommandEmpty>
    <CommandGroup>
      {#each labels as label (label.id)}
        <CommandItem
          value={label.id}
          keywords={[label.name]}
          data-checked={selected.has(label.id)}
          onSelect={() => toggle(label.id)}
        >
          <span aria-hidden="true" class="size-2 shrink-0 rounded-full" style:background-color={label.color}></span>
          <span class="truncate">{label.name}</span>
        </CommandItem>
      {/each}
      {#if canCreate && name && !exact}
        <!-- forceMount: keep it visible whatever the filter says. -->
        <CommandItem value="__create" forceMount disabled={request.pending} onSelect={() => void create()}>
          <PlusIcon />
          <span class="truncate">{m.issues_label_create({ name })}</span>
        </CommandItem>
      {/if}
    </CommandGroup>
  </CommandList>
</Command>
