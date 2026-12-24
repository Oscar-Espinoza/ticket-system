// Personal API keys. Scoped to the session user: a key id belonging to someone
// else is "not found". The plaintext key is returned once, from createApiKey.

import { userAction } from '@/lib/action-auth';
import { m } from '@/lib/i18n';
import { and, count, eq, isNull } from 'drizzle-orm';

import { db } from '@/lib/db';
import { apiKeys } from '@/db/schema';
import { generateApiKey } from '@/lib/api-auth';
import {
  fail,
  refreshesData,
  requiredText,
  type ActionResult,
} from '@/lib/server/action-kit';

export interface ApiKeyView {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

const NAME_MAX = 60;
const KEYS_MAX = 25;

type CreatedKey = ActionResult<{ apiKey: ApiKeyView; key: string }, 'name'>;

export const createApiKey = userAction(async (input: { name: string }, { userId }): Promise<CreatedKey> => {
  const name = requiredText(input?.name, 'name', NAME_MAX);

  const [{ total }] = await db
    .select({ total: count() })
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)));
  if (total >= KEYS_MAX) {
    return fail(m.settings_err_keys_max({ max: KEYS_MAX }));
  }

  const { key, prefix, hash } = generateApiKey();
  const createdAt = new Date();
  const id = crypto.randomUUID();
  await db.insert(apiKeys).values({ id, userId, name, prefix, keyHash: hash, createdAt });

  refreshesData();
  return {
    ok: true,
    key,
    apiKey: { id, name, prefix, createdAt: createdAt.toISOString(), lastUsedAt: null },
  };
});

export const revokeApiKey = userAction(async (input: { id: string }, { userId }): Promise<ActionResult> => {
  if (typeof input?.id !== 'string') return fail(m.settings_err_key_not_found());

  const [row] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(apiKeys.id, input.id),
        eq(apiKeys.userId, userId),
        isNull(apiKeys.revokedAt),
      ),
    )
    .returning({ id: apiKeys.id });
  if (!row) return fail(m.settings_err_key_not_found());

  refreshesData();
  return { ok: true };
});
