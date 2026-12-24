// Attachment actions (list, add link, delete). File uploads go through
// POST /api/attachments instead: server actions cap request bodies at 1 MB.

import { projectAction, roleAllows } from '@/lib/action-auth';
import {
  addLinkAttachment,
  readAttachments,
  removeAttachment,
  type AttachmentResult,
  type AttachmentsResult,
} from '@/lib/attachments';
import { refreshesData } from '@/lib/server/action-kit';

export const getIssueAttachments = projectAction('read', async (input: {
  projectId: string;
  ticketId: string;
}): Promise<AttachmentsResult> => {
  return readAttachments(input.projectId, input.ticketId);
});

export const addLink = projectAction('write', async (input: {
  projectId: string;
  ticketId: string;
  url: string;
  title?: string;
}, { userId }): Promise<AttachmentResult> => {
  const result = await addLinkAttachment(userId, input.projectId, input);
  // The issue's updatedAt moved (timeline refresh).
  if (result.ok) refreshesData();
  return result;
});

export const deleteAttachment = projectAction('write', async (input: {
  projectId: string;
  attachmentId: string;
}, { userId, role }): Promise<{ ok: true } | { ok: false; error: string }> => {
  const result = await removeAttachment(
    { userId, canAdminister: roleAllows(role, 'admin') },
    input.projectId,
    input.attachmentId,
  );
  if (result.ok) refreshesData();
  return result;
});
