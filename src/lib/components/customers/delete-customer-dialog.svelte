<!-- Admin-only delete confirmation. Open while `customer` is set. -->
<script lang="ts">
  import { toast } from 'svelte-sonner';

  import { m } from '@/lib/i18n';

  import type { CustomerRow } from '@/lib/customer-model';
  import { deleteCustomer } from '@/lib/actions/customers';
  import { useProjectData } from '@/lib/components/project/project-data.svelte';
  import { ActionRunner } from '@/lib/svelte/action-runner.svelte';
  import ConfirmDialog from '@/lib/components/confirm-dialog.svelte';

  let {
    customer,
    onOpenChange,
    onDeleted,
  }: {
    /** Open while set. */
    customer: Pick<CustomerRow, 'id' | 'name'> | null;
    onOpenChange: (open: boolean) => void;
    onDeleted?: () => void;
  } = $props();

  const data = useProjectData();
  const request = new ActionRunner();

  async function remove() {
    if (!customer || request.pending) return;
    const target = customer;
    const done = await request.run(() => deleteCustomer({ projectId: data.project.id, id: target.id }));
    if (!done) return;
    toast.success(m.auth_customers_deleted({ name: target.name }));
    onOpenChange(false);
    onDeleted?.();
  }
</script>

<ConfirmDialog
  bind:open={() => customer !== null, onOpenChange}
  title={m.auth_customers_delete_title({ name: customer?.name ?? '' })}
  description={m.auth_customers_delete_description()}
  confirm={m.auth_customers_delete_confirm()}
  onConfirm={remove}
  pending={request.pending}
  keepOpen
/>
