// Daily jobs, run by /api/cron/daily (Vercel Hobby allows one cron a day).
// Each job lives in its own file under ./jobs and owns its failures; one
// failing job never stops the others.

import { MINUTE_MS } from '@/lib/time';

async function defaultJobs(): Promise<Record<string, (now: Date) => Promise<string>>> {
  const [
    { run: automations },
    { run: recurring },
    { run: sla },
    { run: followUps },
    { run: digests },
    { run: pulse },
    { run: webhookRetries },
    { run: inboundWebhooks },
    { run: collabPrune },
    { run: oauthDcrCleanup },
  ] = await Promise.all([
    import('./jobs/automations'),
    import('./jobs/recurring'),
    import('./jobs/sla'),
    import('./jobs/follow-ups'),
    import('./jobs/digests'),
    import('./jobs/pulse'),
    import('./jobs/webhook-retries'),
    import('./jobs/inbound-webhooks'),
    import('./jobs/collab-prune'),
    import('./jobs/oauth-dcr-cleanup'),
  ]);
  return { automations, recurring, sla, followUps, digests, pulse, webhookRetries, inboundWebhooks, collabPrune, oauthDcrCleanup };
}

/**
 * A job still running after this is reported and the next job starts. The
 * slow job keeps running in the background, and until it settles later runs
 * skip it rather than start a second copy that would read the same state and
 * repeat its work.
 */
export const JOB_TIMEOUT_MS = 10 * MINUTE_MS;

const inFlight = new Map<string, Promise<unknown>>();

function withTimeout<T>(work: Promise<T>, ms: number, name: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${name} still running after ${ms} ms`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export async function runDailyJobs(
  now = new Date(),
  jobs?: Record<string, (now: Date) => Promise<string>>,
  timeoutMs = JOB_TIMEOUT_MS,
): Promise<Record<string, string>> {
  const activeJobs = jobs ?? (await defaultJobs());
  const results: Record<string, string> = {};
  for (const [name, job] of Object.entries(activeJobs)) {
    if (inFlight.has(name)) {
      console.error(`[cron] ${name} skipped: its previous run has not finished`);
      results[name] = 'skipped: previous run still in progress';
      continue;
    }
    try {
      const work = Promise.resolve().then(() => job(now));
      const tracked = work.then(
        () => undefined,
        () => undefined,
      );
      inFlight.set(name, tracked);
      void tracked.then(() => {
        if (inFlight.get(name) === tracked) inFlight.delete(name);
      });
      results[name] = await withTimeout(work, timeoutMs, name);
    } catch (err) {
      console.error(`[cron] ${name} failed`, err);
      results[name] = `error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  return results;
}
