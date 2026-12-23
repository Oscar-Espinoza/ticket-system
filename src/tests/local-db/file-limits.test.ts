// Files live in the database: they must never fill it, and must keep opening.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { db } from '@/lib/db';
import { attachments } from '@/db/schema';
import { addFileAttachment, getAttachmentFile } from '@/lib/attachments';
import { createIssue } from '@/lib/issue-service';
import { createUpload } from '@/lib/uploads';
import { localDb, makeProject, makeUser } from './fixtures';

const MB = 1024 * 1024;
const png = (mb: number) => Object.assign(new Uint8Array(mb * MB), { 0: 0x89, 1: 0x50, 2: 0x4e, 3: 0x47 });

describe.skipIf(!localDb)('room for files', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('refuses a file over the project or the total limit, and keeps opening the stored ones', async () => {
    const user = await makeUser('files');
    const [full, other] = await Promise.all([makeProject(user, 'FUL'), makeProject(user, 'OTH')]);
    const issue = await createIssue({ userId: user }, full, { title: 'With files' });
    if (!issue.ok) throw new Error('setup');
    const attach = () => addFileAttachment(user, full, { ticketId: issue.issue.id, name: 'a.png', type: 'image/png', bytes: png(1) });
    const paste = (project: string) => createUpload(user, project, { name: 'b.png', type: 'image/png', bytes: png(1) });

    vi.stubEnv('FILE_LIMIT_TOTAL_MB', '0');
    vi.stubEnv('FILE_LIMIT_PROJECT_MB', '2');
    const first = await attach();
    expect(first.ok && (await paste(full)).ok).toBe(true);
    expect(await attach()).toMatchObject({ ok: false, error: expect.stringContaining('This project’s files have reached their limit of 2 MB') });
    expect(await paste(full)).toMatchObject({ ok: false });
    expect(await paste(other)).toMatchObject({ ok: true });

    vi.stubEnv('FILE_LIMIT_TOTAL_MB', '1');
    expect(await paste(other)).toMatchObject({ ok: false, error: expect.stringContaining('all projects together') });
    if (first.ok) expect((await getAttachmentFile(user, first.attachment.id))?.dataBase64).toHaveLength(Math.ceil(MB / 3) * 4);

    // Hosted defaults: 100 MB a project, counted from what was stored.
    vi.stubEnv('FILE_LIMIT_TOTAL_MB', '');
    vi.stubEnv('FILE_LIMIT_PROJECT_MB', '');
    await db.insert(attachments).values({ id: crypto.randomUUID(), ticketId: issue.issue.id, kind: 'file', title: 'big', size: 97 * MB, createdAt: new Date() });
    expect((await attach()).ok).toBe(true);
    expect((await attach()).ok).toBe(false);
    vi.stubEnv('SELF_HOSTED', 'true');
    expect((await attach()).ok).toBe(true);
  });
});
