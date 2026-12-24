// createProject: the "new project" dialog's action. The session decides the
// owner; the ticket key must match /^[A-Z]{2,6}$/ here (the client transform is
// UX only).

import { userAction } from '@/lib/action-auth';
import { createProjectRecord } from '@/lib/server/project-create';
import { refreshesData } from '@/lib/server/action-kit';

export const createProject = userAction(async (
  { name, ticketKey, templateId }: { name: string; ticketKey: string; templateId?: string },
  { userId },
) => {
  const created = await createProjectRecord({ userId, name, ticketKey, templateId });
  if (created.ok) refreshesData();
  return created;
});
