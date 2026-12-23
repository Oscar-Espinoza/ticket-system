// SvelteKit 3 app + Vitest config (SvelteKit 3 reads its options from here;
// there is no svelte.config.js).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import adapterNode from '@sveltejs/adapter-node';
import adapterVercel from '@sveltejs/adapter-vercel';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { PARAGLIDE_OPTIONS } from './paraglide.options.js';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const pkgFile = (path: string) => fileURLToPath(new URL(`./node_modules/${path}`, import.meta.url));

function bareOrigin(url: string | undefined): `http://${string}` | `https://${string}` | undefined {
  if (!url) return undefined;
  try {
    const origin = new URL(url).origin;
    return /^https?:\/\//.test(origin) ? (origin as `https://${string}`) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `import html from './ui/app.html?raw'` (src/lib/server/mcp/ui.ts) reads the
 * MCP Apps view bundle that `npm run build:mcp-ui` generates (gitignored). On a
 * fresh checkout, tests and `vite dev` get a placeholder page instead of a
 * resolve error; a production build refuses to continue without the bundle
 * (`prebuild` builds it first).
 */
function mcpUiBundle(command: 'build' | 'serve'): Plugin {
  const bundle = fileURLToPath(new URL('./src/lib/server/mcp/ui/app.html', import.meta.url));
  const placeholder = '\0mcp-ui-bundle-placeholder';
  return {
    name: 'mcp-ui-bundle',
    enforce: 'pre',
    resolveId: {
      filter: { id: /(?:^|\/)ui\/app\.html\?raw$/ },
      handler() {
        if (existsSync(bundle)) return null;
        if (command === 'build') this.error('src/lib/server/mcp/ui/app.html is missing: run `npm run build:mcp-ui` first.');
        return placeholder;
      },
    },
    load: {
      filter: { id: new RegExp(`^${placeholder}$`) },
      handler() {
        const html = '<!doctype html><title>Ticket System</title><p>The MCP view bundle has not been built (npm run build:mcp-ui).</p>';
        return `export default ${JSON.stringify(html)};`;
      },
    },
  };
}

function newestMtime(dir: string): number {
  if (!existsSync(dir)) return 0;
  const st = statSync(dir);
  if (!st.isDirectory()) return st.mtimeMs;
  let max = st.mtimeMs;
  for (const name of readdirSync(dir)) {
    const t = newestMtime(join(dir, name));
    if (t > max) max = t;
  }
  return max;
}

/**
 * Vitest uses pre-compiled `locale-modules` in `.svelte-kit/paraglide-test`
 * (loaded natively by Node via `server.deps.external`) instead of Paraglide's
 * 1,500+ virtual modules. Recompiles only when `messages/` changes and leaves
 * `src/lib/paraglide` untouched so `svelte-check --incremental` stays warm.
 */
async function vitestParaglide(): Promise<Plugin> {
  const outdir = fileURLToPath(new URL('./.svelte-kit/paraglide-test', import.meta.url));
  const marker = join(outdir, 'messages', '_index.js');
  const outMtime = existsSync(marker) ? statSync(marker).mtimeMs : 0;
  const inMtime = Math.max(newestMtime('messages'), newestMtime('project.inlang/settings.json'), newestMtime('paraglide.options.js'));
  if (outMtime <= inMtime) {
    const { compile } = await import('@inlang/paraglide-js');
    await compile({ ...PARAGLIDE_OPTIONS, outdir, outputStructure: 'locale-modules', emitTsDeclarations: false });
  }
  return {
    name: 'vitest-paraglide',
    enforce: 'pre',
    resolveId: {
      filter: { id: /(?:^@\/lib\/paraglide\/|\/src\/lib\/paraglide\/)/ },
      handler(source) {
        const sub = source.replace(/^.*\/paraglide\//, '');
        const candidate = join(outdir, sub.endsWith('.js') ? sub : `${sub}.js`);
        return existsSync(candidate) ? candidate : null;
      },
    },
  };
}

/**
 * Wrap Paraglide's Vite plugins with Rolldown native hook filters so Rust skips
 * JS bridge calls for non-Paraglide modules. During `vite build`, write the
 * tiny virtual-module facade into `.svelte-kit/paraglide-build` so parallel
 * `svelte-check --incremental` never races with or invalidates `src/lib/paraglide`.
 */
function filteredParaglidePlugins(command: 'build' | 'serve'): Plugin[] {
  const buildOutdir = fileURLToPath(new URL('./.svelte-kit/paraglide-build', import.meta.url));
  const opts =
    command === 'build'
      ? { ...PARAGLIDE_OPTIONS, outdir: buildOutdir }
      : PARAGLIDE_OPTIONS;
  const plugins = paraglideVitePlugin(opts) as unknown as Plugin | Plugin[];
  const list = Array.isArray(plugins) ? plugins : [plugins];
  const rewritePlugin: Plugin[] =
    command === 'build'
      ? [
          {
            name: 'paraglide-build-outdir-alias',
            enforce: 'pre',
            resolveId: {
              filter: { id: /(?:^@\/lib\/paraglide\/|\/src\/lib\/paraglide\/)/ },
              handler(source, importer) {
                const sub = source.replace(/^.*\/paraglide\//, '');
                return this.resolve(join(buildOutdir, sub), importer, { skipSelf: true });
              },
            },
          },
        ]
      : [];
  return [
    ...rewritePlugin,
    ...list.map((plugin) => {
      if (plugin.name === 'paraglide-virtual-messages') {
        const origResolveId = typeof plugin.resolveId === 'function' ? plugin.resolveId : plugin.resolveId?.handler;
        const origLoad = typeof plugin.load === 'function' ? plugin.load : plugin.load?.handler;
        return {
          ...plugin,
          ...(origResolveId
            ? {
                resolveId: {
                  filter: { id: /^(?:\0?virtual:paraglide\/|\.)|paraglide(?:-build)?\/messages|(?:^|\/)messages(?:\.js)?$/ },
                  handler: origResolveId,
                },
              }
            : {}),
          ...(origLoad
            ? {
                load: {
                  filter: { id: /^\0virtual:paraglide\// },
                  handler: origLoad,
                },
              }
            : {}),
        };
      }
      if (plugin.name === 'paraglide-virtual-message-imports') {
        const origTransform = typeof plugin.transform === 'function' ? plugin.transform : plugin.transform?.handler;
        return {
          ...plugin,
          ...(origTransform
            ? {
                transform: {
                  filter: { id: { exclude: [/\/node_modules\//, /^\0/] }, code: 'messages' },
                  handler: origTransform,
                },
              }
            : {}),
        };
      }
      return plugin;
    }),
  ];
}

export default defineConfig(async ({ mode, command }) => {
  // Vite and SvelteKit don't put .env / .env.local into process.env, and the
  // server code reads process.env. Real environment variables win over files.
  Object.assign(process.env, { ...loadEnv(mode, process.cwd(), ''), ...process.env });
  // Public values inlined at build time. NEXT_PUBLIC_* are the legacy names,
  // still accepted so existing .env files and deployments work.
  const appUrl = process.env.PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  const vapidKey = process.env.PUBLIC_VAPID_PUBLIC_KEY ?? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const isVitest = Boolean(process.env.VITEST);

  return {
    plugins: [
      mcpUiBundle(command),
      ...(isVitest ? [await vitestParaglide()] : filteredParaglidePlugins(command)),
      ...(!isVitest ? [tailwindcss()] : []),
      await sveltekit({
        adapter: process.env.VERCEL ? adapterVercel({ runtime: 'nodejs24.x' }) : adapterNode(),
        compilerOptions: {
          runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true),
          experimental: { async: true },
        },
        experimental: { remoteFunctions: true },
        // '@/…' → 'src/…' (deprecated option, still supported in 3.x).
        alias: { '@': 'src' },
        files: { assets: 'public' },
        // SvelteKit's own origin check would reject SAML/OAuth token posts and
        // Slack callbacks (no Origin header); src/hooks.server.ts does the check
        // with those exemptions. Remote functions keep Kit's own check.
        csrf: { trustedOrigins: ['*'] },
        // Build-time origin (adapter-node no longer reads ORIGIN): the URL people open.
        paths: { origin: bareOrigin(appUrl) },
      }),
    ],
    resolve: {
      alias: [
        // CSS-only packages exported under the "style" condition only: Tailwind's
        // Vite plugin resolves their @import without it in the SSR build.
        { find: /^tw-animate-css$/, replacement: pkgFile('tw-animate-css/dist/tw-animate.css') },
        { find: /^shadcn-svelte\/tailwind\.css$/, replacement: pkgFile('shadcn-svelte/dist/tailwind.css') },
      ],
    },
    define: {
      'process.env.PUBLIC_APP_URL': JSON.stringify(appUrl ?? ''),
      'process.env.PUBLIC_VAPID_PUBLIC_KEY': JSON.stringify(vapidKey ?? ''),
    },
    // Fixed port, so .env.local and OAuth callback URLs keep working.
    server: { port: 3000 },
    preview: { port: 3000 },
    test: {
      environment: 'node',
      globals: true,
      setupFiles: ['src/tests/setup.ts'],
      testTimeout: 15_000,
      server: {
        deps: {
          external: [/\/\.svelte-kit\/paraglide-test\//],
        },
      },
    },
    build: {
      reportCompressedSize: false,
      rolldownOptions: {
        output: {
          // Keep the tiny Svelte runtime grouped and split heavy lazy-loaded
          // editor/markdown/dnd libraries into bounded chunks (without pulling
          // shared deps like @floating-ui into lazy editor chunks).
          codeSplitting: {
            groups: [
              { name: 'floating-ui', priority: 50, test: /node_modules[\\/]@floating-ui[\\/]/ },
              { name: 'collab', priority: 45, test: /node_modules[\\/](?:yjs|y-prosemirror|lib0)[\\/]/ },
              { name: 'markdown-parse', priority: 45, test: /node_modules[\\/](?:marked|linkifyjs|tiptap-markdown)[\\/]/ },
              { name: 'prosemirror-view', priority: 45, test: /node_modules[\\/]prosemirror-view[\\/]/ },
              { name: 'prosemirror-core', priority: 42, test: /node_modules[\\/]prosemirror-(?:state|model|transform)[\\/]/ },
              { name: 'prosemirror', priority: 40, test: /node_modules[\\/]prosemirror-[^\\/]+[\\/]/ },
              { name: 'tiptap', priority: 30, test: /node_modules[\\/]@tiptap[\\/]/ },
              { name: 'micromark', priority: 30, test: /node_modules[\\/]micromark/ },
              { name: 'svelte', priority: 10, test: /node_modules[\\/](?:svelte|esm-env|devalue)[\\/]/ },
            ],
          },
        },
      },
    },
  };
});
