<!-- The new backup codes, shown once. Mounted only while open. -->
<script lang="ts">
  import { m } from '@/lib/i18n';
  import { Button } from '@/lib/components/ui/button';
  import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
  } from '@/lib/components/ui/dialog';
  import BackupCodes from './backup-codes.svelte';

  let {
    title,
    description,
    codes,
    onClose,
  }: { title: string; description: string; codes: string[]; onClose: () => void } = $props();
</script>

<Dialog open onOpenChange={(open) => !open && onClose()}>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
    </DialogHeader>
    <BackupCodes {codes} />
    <DialogFooter>
      <Button onclick={onClose}>{m.common_done()}</Button>
    </DialogFooter>
  </DialogContent>
</Dialog>
