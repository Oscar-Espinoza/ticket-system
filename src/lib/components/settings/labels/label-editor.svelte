<script lang="ts">
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';

  import { createLabel, updateLabel } from '@/lib/actions/labels';
  import { m } from '@/lib/i18n';
  import { LABEL_DESCRIPTION_MAX, LABEL_NAME_MAX } from '@/lib/label-model';
  import type { ProjectLabel } from '@/lib/project-data-types';
  import NamedColorEditor from '../named-color-editor.svelte';
  import { PRESET_COLORS } from '../workflow/color-picker.svelte';

  let {
    projectId,
    label,
    onDone,
  }: {
    projectId: string;
    /** Absent = creating a new label. */
    label?: ProjectLabel;
    onDone: () => void;
  } = $props();

  const randomColor = PRESET_COLORS[Math.floor(Math.random() * PRESET_COLORS.length)];
  const initial = untrack(() => label ?? { color: randomColor });
</script>

<NamedColorEditor
  {initial}
  nameLabel={m.settings_labels_name()}
  colorLabel={m.settings_labels_color()}
  submit={label ? m.common_save() : m.settings_labels_create()}
  maxName={LABEL_NAME_MAX}
  maxDescription={LABEL_DESCRIPTION_MAX}
  save={(values) =>
    label ? updateLabel({ projectId, id: label.id, ...values }) : createLabel({ projectId, ...values })}
  onDone={(name) => {
    if (name) toast.success(label ? m.settings_labels_updated_toast() : m.settings_labels_created_toast({ name }));
    onDone();
  }}
/>
