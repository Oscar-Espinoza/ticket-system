// The public request form: anyone with the link can send, once per form.
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { db } from '@/lib/db';
import { customerRequests, projects, tickets } from '@/db/schema';
import { signFormStamp } from '@/lib/integrations/intake';
import { submitIntakeRequest } from '@/lib/server/actions/intake';
import { localDb, makeProject, makeUser } from './fixtures';

describe.skipIf(!localDb)('public request form', () => {
  it('stores one request when the first attempt fails halfway and is sent again', async () => {
    const project = await makeProject(await makeUser('intake'), 'INT');
    await db.update(projects).set({ intakeToken: project }).where(eq(projects.id, project));
    const form = new FormData();
    const sent = { token: project, stamp: signFormStamp(Date.now() - 60_000), email: 'someone@test.local', title: 'It broke', description: 'Badly' };
    for (const [key, value] of Object.entries(sent)) form.set(key, value);
    const send = () => submitIntakeRequest({}, form);
    const stored = async () => [
      await db.$count(tickets, eq(tickets.projectId, project)),
      await db.$count(customerRequests, eq(customerRequests.projectId, project)),
    ];

    const insert = db.insert.bind(db);
    const spy = vi.spyOn(db, 'insert').mockImplementation(((table: Parameters<typeof db.insert>[0]) => {
      if (table === customerRequests) throw new Error('connection lost');
      return insert(table);
    }) as typeof db.insert);
    await expect(send()).rejects.toThrow('connection lost');
    spy.mockRestore();
    expect(await stored()).toEqual([1, 0]);

    expect(await send()).toEqual({ status: 'success' });
    expect(await send()).toEqual({ status: 'success' });
    expect(await stored()).toEqual([1, 1]);

    form.set('title', 'Something else');
    expect(await send()).toEqual({ status: 'success' });
    expect(await stored()).toEqual([2, 2]);
  });
});
