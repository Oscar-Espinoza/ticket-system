// Compiles messages/*.json to src/lib/paraglide (gitignored) without Vite, for
// `npm run check` and `npm run prepare`. Skips work when outputs are up to date
// so `svelte-check --incremental` keeps its cache.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PARAGLIDE_OPTIONS } from '../paraglide.options.js';

function newestMtime(path) {
  if (!existsSync(path)) return 0;
  const st = statSync(path);
  if (!st.isDirectory()) return st.mtimeMs;
  let max = st.mtimeMs;
  for (const name of readdirSync(path)) {
    const t = newestMtime(join(path, name));
    if (t > max) max = t;
  }
  return max;
}

const marker = join(PARAGLIDE_OPTIONS.outdir, 'messages.d.ts');
const outMtime = existsSync(marker) ? statSync(marker).mtimeMs : 0;
const inMtime = Math.max(
  newestMtime('messages'),
  newestMtime('project.inlang/settings.json'),
  newestMtime('paraglide.options.js'),
);

if (outMtime <= inMtime) {
  const { compile } = await import('@inlang/paraglide-js');
  // Use compact locale-modules (~17 files instead of ~7,100 message-modules) so
  // svelte-check and eslint stay fast; Vite builds use virtual-modules in-memory.
  await compile({ ...PARAGLIDE_OPTIONS, outputStructure: 'locale-modules' });
}
