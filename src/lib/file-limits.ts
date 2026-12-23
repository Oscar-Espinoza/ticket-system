// How much room uploaded files may take. Their bytes live in Postgres as base64
// (about 1.4 times the file), and Neon's free database is 1 GB for everything:
// when it is full, nobody can write anything. The defaults keep files under
// 420 MB of it. Files already stored always open; only new ones are refused.
// Change both here, or per installation with FILE_LIMIT_TOTAL_MB and
// FILE_LIMIT_PROJECT_MB (0 = no limit). A self-hosted server has none by default.

import { sql } from 'drizzle-orm';

import { attachments, tickets, uploads } from '@/db/schema';
import { db } from '@/lib/db';
import { m } from '@/lib/i18n';

const DEFAULT_MB = { total: 300, project: 100 };

function limitMb(kind: keyof typeof DEFAULT_MB): number {
  const set = process.env[kind === 'total' ? 'FILE_LIMIT_TOTAL_MB' : 'FILE_LIMIT_PROJECT_MB']?.trim();
  const mb = set ? Number(set) : NaN;
  if (Number.isFinite(mb) && mb >= 0) return mb || Infinity;
  return process.env.SELF_HOSTED === 'true' ? Infinity : DEFAULT_MB[kind];
}

/** Why a file of `size` bytes can't be added to the project, as text for the person; null when it fits. */
export async function fileLimitError(projectId: string, size: number): Promise<string | null> {
  const [total, project] = [limitMb('total'), limitMb('project')];
  if (total === Infinity && project === Infinity) return null;
  const { rows } = await db.execute<{ total: string; project: string }>(sql`
    select coalesce(sum(size), 0) as total, coalesce(sum(size) filter (where project_id = ${projectId}), 0) as project
    from (
      select a.size, t.project_id from ${attachments} a join ${tickets} t on t.id = a.ticket_id where a.kind = 'file'
      union all
      select size, project_id from ${uploads}
    ) files
  `);
  const over = (used: string, mb: number) => Number(used) + size > mb * 1024 * 1024;
  if (over(rows[0].project, project)) return m.editor_err_project_files_full({ max: `${project} MB` });
  if (over(rows[0].total, total)) return m.editor_err_all_files_full({ max: `${total} MB` });
  return null;
}
