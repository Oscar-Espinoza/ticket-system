// Project document mutations. Everything needs write access to the document's
// project (guests read only); the project is always taken from the stored row,
// never from the client, and a linked epic must belong to that same project.

import { and, eq } from 'drizzle-orm';

import { documents, epics } from '@/db/schema';
import {
  CONTENT_MAX,
  documentTemplates,
  ICON_MAX,
  TITLE_MAX,
  isTemplateId,
  type DocumentTemplateId,
} from '@/lib/document-model';
import { projectAction, roleAllows, userAction } from '@/lib/action-auth';
import { deleteCollabState } from '@/lib/collab/store';
import { db } from '@/lib/db';
import { getDocumentAccess } from '@/lib/documents';
import {
  fail,
  refreshesData,
  refuse,
  sentFields,
  type ActionResult,
} from '@/lib/server/action-kit';
import { m } from '@/lib/i18n';
import { isEntityId } from '@/lib/ids';
import { clippedText } from '@/lib/text';

export type DocumentActionResult = ActionResult<{ id: string }>;

async function epicInProject(epicId: unknown, projectId: string): Promise<string | null> {
  if (epicId === null) return null;
  if (!isEntityId(epicId)) refuse(m.auth_docs_epic_not_in_project());
  const [row] = await db
    .select({ id: epics.id })
    .from(epics)
    .where(and(eq(epics.id, epicId), eq(epics.projectId, projectId)))
    .limit(1);
  return row ? row.id : refuse(m.auth_docs_epic_not_in_project());
}

/** The document, when the caller may write to its project. */
async function writableDocument(documentId: unknown, userId: string) {
  const access = isEntityId(documentId) ? await getDocumentAccess(documentId, userId) : null;
  // Same answer for "missing" and "not yours" (no id probing).
  if (!access || !roleAllows(access.role, 'write')) return refuse(m.auth_docs_not_found());
  return { id: documentId as string, projectId: access.projectId, archivedAt: access.archivedAt };
}

function cleanTitle(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) || m.auth_docs_untitled() : m.auth_docs_untitled();
}

export const createDocument = projectAction('write', async (input: {
  projectId: string;
  template?: DocumentTemplateId;
  epicId?: string | null;
  title?: string;
}, { userId }): Promise<DocumentActionResult> => {
  const projectId = input.projectId;

  const template = documentTemplates().find((t) => t.id === (isTemplateId(input.template) ? input.template : 'blank'))!;
  const epicId = input.epicId === undefined ? null : await epicInProject(input.epicId, projectId);

  const now = new Date();
  const id = crypto.randomUUID();
  await db.insert(documents).values({
    id,
    projectId,
    epicId,
    title: cleanTitle(input.title ?? template.title),
    icon: template.icon,
    content: template.content(),
    createdById: userId,
    updatedById: userId,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  });
  refreshesData();
  return { ok: true, id };
});

export const updateDocument = userAction(async (input: {
  id: string;
  title?: string;
  icon?: string | null;
  epicId?: string | null;
}, { userId }): Promise<DocumentActionResult> => {
  const doc = await writableDocument(input?.id, userId);
  if (doc.archivedAt) return fail(m.auth_docs_unarchive_to_edit());

  const patch = await sentFields(input, {
    title: cleanTitle,
    icon: (value) => clippedText(value, ICON_MAX),
    epicId: (value) => epicInProject(value, doc.projectId),
  });
  if (Object.keys(patch).length === 0) return { ok: true, id: doc.id };

  await db
    .update(documents)
    .set({ ...patch, updatedById: userId, updatedAt: new Date() })
    .where(eq(documents.id, doc.id));
  refreshesData();
  return { ok: true, id: doc.id };
});

/**
 * The markdown snapshot of the collaborative state (search, previews, export,
 * backlinks). Sent by the active editor after typing pauses — last writer wins.
 * No revalidation: the open editor is the live view, lists are dynamic.
 */
export const saveDocumentContent = userAction(async (input: {
  id: string;
  content: string;
}, { userId }): Promise<DocumentActionResult> => {
  if (typeof input?.content !== 'string') return fail(m.auth_docs_invalid_content());
  if (input.content.length > CONTENT_MAX) return fail(m.auth_docs_too_long());
  const doc = await writableDocument(input.id, userId);
  if (doc.archivedAt) return fail(m.auth_docs_unarchive_to_edit());

  await db
    .update(documents)
    .set({ content: input.content.trim(), updatedById: userId, updatedAt: new Date() })
    .where(eq(documents.id, doc.id));
  return { ok: true, id: doc.id };
});

const setArchivedAction = (archived: boolean) =>
  userAction(async (input: { id: string }, { userId }): Promise<DocumentActionResult> => {
    const doc = await writableDocument(input?.id, userId);
    const now = new Date();
    await db
      .update(documents)
      .set({ archivedAt: archived ? now : null, updatedById: userId, updatedAt: now })
      .where(eq(documents.id, doc.id));
    refreshesData();
    return { ok: true, id: doc.id };
  });

export const archiveDocument = setArchivedAction(true);
export const unarchiveDocument = setArchivedAction(false);

/** Permanent: the row, its collaborative state and its awareness rows. */
export const deleteDocument = userAction(async (input: { id: string }, { userId }): Promise<DocumentActionResult> => {
  const doc = await writableDocument(input?.id, userId);
  await db.batch([db.delete(documents).where(eq(documents.id, doc.id)), ...deleteCollabState('doc', doc.id)]);
  refreshesData();
  return { ok: true, id: doc.id };
});
