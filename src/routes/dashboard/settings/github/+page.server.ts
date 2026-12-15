import { loadGithubIdentity } from '@/lib/components/github/account.server';
import { requireUser } from '@/lib/session';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => loadGithubIdentity((await requireUser()).id, url);
