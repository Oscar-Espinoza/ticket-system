// MCP Apps views security (Markdown XSS, CSS colour, iframe CSP/source scan,
// postMessage origin/link checks) and real bug regressions (re-serialized card
// refresh f49df3f, edited-draft request_id + unconfirmed writes f4814b9,
// Markdown block-start escaping 892b093).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { render } from 'svelte/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { IssueDetail, IssueDetailView, McpStructuredContent } from '@/lib/server/mcp/contracts';
import { userContentInline } from '@/lib/server/mcp/format';
import { Host } from '../mcp-ui/lib/host';
import { safeColor } from '../mcp-ui/lib/model';
import { runRefresh } from '../mcp-ui/lib/refresh';
import { IssueWriter, requestFor, type CallFn, type ToolOutcome, type WriteSpec } from '../mcp-ui/lib/write.svelte';

let Markdown: typeof import('../mcp-ui/Markdown.svelte').default;

beforeAll(async () => {
  vi.stubGlobal('window', { parent: {}, addEventListener: () => undefined });
  Markdown = (await import('../mcp-ui/Markdown.svelte')).default;
});
afterEach(() => vi.unstubAllGlobals());

const renderMd = (source: string) =>
  (render(Markdown, { props: { source } }) as { body: string }).body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^<div class="prose-view">|<\/div>$/g, '');

describe('MCP UI Markdown XSS & CSS safety', () => {
  it('escapes raw HTML, blocks HTML blocks, strips images, and allows only safe button links', () => {
    const raw = renderMd('use <div> or <script>alert(1)</script> and <img src=x onerror=alert(1)>');
    expect(raw).toContain('&lt;script>alert(1)&lt;/script>');
    expect(raw).not.toMatch(/<(?:div|script|img)\b|<[^>]*\bonerror=/i);

    expect(renderMd('<div onclick="x()">\nhello\n</div>\n\nafter')).toMatch(/<pre><code>&lt;div onclick="x\(\)">\nhello\n&lt;\/div>\n<\/code><\/pre>/);

    const hostileLinks = [
      '[a](javascript:alert(1))', '[b](JaVaScRiPt:alert(1))', '[c](&#106;avascript:alert(1))',
      '[d](&#x6A;avascript:alert(1))', '[e](java&#9;script:alert(1))', '[f](data:text/html;base64,PHNjcmlwdD4=)',
      '[g](vbscript:msgbox(1))', '[h](file:///etc/passwd)', '[i](mailto:a@example.com)',
      '[j](//evil.example/x)', '[k]( javascript:alert(1))', '<javascript:alert(1)>', '[l][r]\n\n[r]: javascript:alert(1)',
    ].join('\n\n');
    const out = renderMd(hostileLinks);
    expect(out).not.toMatch(/<(?:a|button)\b|\b(?:href|src|title|on\w+)=/i);

    const safe = renderMd('see [docs](https://example.com/docs?a=1&b=2) ![img](https://x/p.png)');
    expect(safe).toMatch(/<button[^>]*title="https:\/\/example\.com\/docs\?a=1&amp;b=2"[^>]*>docs<\/button>/);
    expect(safe).not.toMatch(/<(?:a|img)\b|src=/i);
    expect(safe).toContain('[image: img]');

    expect(safeColor('#E5A100')).toBe('#E5A100');
    expect(safeColor('red; background:url(//evil)')).toBe('#8b8f97');
    expect(safeColor('var(--x)')).toBe('#8b8f97');
  });

  it('keeps Markdown block-start text inert in inline formatting (892b093)', () => {
    const types = (md: string) => fromMarkdown(md).children.map((n) => n.type);
    for (const v of ['===', '---', '- item', '+ item', '1. item', '2) item']) {
      expect(types(`- **WEB** Website\n  ${userContentInline(v)}`)).toEqual(['list']);
      expect(types(`Row above\n${userContentInline(v)}`)).toEqual(['paragraph']);
    }
    expect(userContentInline('Fix login')).toBe('Fix login');
  });
});

describe('MCP UI sandbox, host isolation & constants', () => {
  it('keeps view sources and built bundle free of network, storage, eval and HTML-injection APIs', () => {
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
    const forbidden = /\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|EventSource|sendBeacon|\{@html|\.innerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new\s+Function|localStorage|sessionStorage|document\.cookie|\bwindow\.open\s*\(|\blocation\.(?:assign|replace)\s*\(|\blocation\.href\s*=|\bsrcdoc\b/;
    for (const f of walk(join(__dirname, '..', 'mcp-ui')).filter((x) => /\.(ts|svelte)$/.test(x))) {
      const code = readFileSync(f, 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/gm, '');
      expect(code, f).not.toMatch(forbidden);
    }
    const bundle = join(__dirname, '..', 'lib', 'server', 'mcp', 'ui', 'app.html');
    expect(existsSync(bundle), 'run npm run build:mcp-ui first').toBe(true);
    const html = readFileSync(bundle, 'utf8');
    expect(html.length).toBeGreaterThan(50_000);
    expect(html).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|new Function|\beval\s*\(|\bwindow\.open\s*\(|\blocation\.(?:assign|replace)\s*\(|\blocation\.href\s*=|\bsrcdoc\b/);
    expect(html).not.toMatch(/<(?:script|link|img)\b[^>]*\b(?:src|href)=["']?(?:https?:)?\/\//i);
  });

  it('ignores non-host postMessage windows and only opens http(s) links', async () => {
    const listeners: ((e: { source: unknown; data: unknown }) => void)[] = [];
    const hostWin = { postMessage: vi.fn() };
    vi.stubGlobal('window', { addEventListener: (_: string, fn: (e: { source: unknown; data: unknown }) => void) => listeners.push(fn) });
    const host = new Host({}, hostWin as unknown as Window);

    const call = host.callTool('get_issue', { key: 'WEB-1' });
    const id = (hostWin.postMessage.mock.calls[0][0] as { id: number }).id;
    listeners.forEach((fn) => fn({ source: {}, data: { jsonrpc: '2.0', id, result: 'forged' } }));
    listeners.forEach((fn) => fn({ source: hostWin, data: { jsonrpc: '2.0', id, result: 'real' } }));
    await expect(call).resolves.toBe('real');

    hostWin.postMessage.mockClear();
    for (const bad of ['mailto:a@example.com', 'javascript:alert(1)', 'file:///etc/passwd', '/relative']) {
      await expect(host.openLink(bad), bad).resolves.toBe(false);
    }
    expect(hostWin.postMessage).not.toHaveBeenCalled();
  });

  it('keeps copied MCP Apps constants in sync with @modelcontextprotocol/ext-apps', async () => {
    const apps = await import('@modelcontextprotocol/ext-apps/server');
    const ui = await import('@/lib/server/mcp/ui');
    expect([ui.RESOURCE_MIME_TYPE, ui.RESOURCE_URI_META_KEY, ui.EXTENSION_ID]).toEqual([
      apps.RESOURCE_MIME_TYPE, apps.RESOURCE_URI_META_KEY, apps.EXTENSION_ID,
    ]);
  });
});

describe('MCP UI refresh & write regressions (f49df3f, f4814b9)', () => {
  const mkDetail = (comments: string[] = []): IssueDetailView => ({
    view: 'issue-detail',
    issue: { id: 'i1', key: 'WEB-3', title: 'Fix', dueDate: null, cycle: null, state: { id: 's', name: 'Todo', type: 'unstarted', color: '#888' }, comments: comments.map((id) => ({ id, body: 'x' })) } as unknown as IssueDetail,
  });

  it('treats re-serialized copies (dropped nulls, reordered keys, no viewerId) as unchanged and blocks non-read refresh', async () => {
    const shown = mkDetail();
    const reserialized = JSON.parse(JSON.stringify(shown, (_k, v) => (v === null ? undefined : v)));
    reserialized.issue = Object.fromEntries(Object.entries(reserialized.issue).reverse());
    const fresh: McpStructuredContent = { ...shown, issue: { ...shown.issue, viewerId: 'u-me' } };
    expect(JSON.stringify(reserialized)).not.toContain('null');
    const call = vi.fn<CallFn>(async () => ({ ok: true, content: fresh, text: 'ok' }));
    await expect(runRefresh(reserialized, { tool: 'get_issue', args: { key: 'WEB-3' } }, call)).resolves.toEqual({ kind: 'unchanged' });

    call.mockClear();
    await expect(runRefresh(shown, { tool: 'update_issue', args: { key: 'WEB-3' } }, call)).resolves.toMatchObject({ kind: 'failed' });
    expect(call).not.toHaveBeenCalled();
  });

  it('mints a new request id on edited drafts and blocks writes while a timed-out write is unconfirmed', async () => {
    const first = requestFor(null, 'A');
    expect(requestFor(first, 'A').id).toBe(first.id);
    expect(requestFor(first, 'B').id).not.toBe(first.id);

    const noAnswer: ToolOutcome = { ok: false, text: 'timeout', content: null, indeterminate: true };
    const queue: ToolOutcome[] = [noAnswer, noAnswer, { ok: true, text: 'ok', content: mkDetail(['req-1']) }];
    const call = vi.fn<CallFn>(async () => queue.shift()!);
    const onSaved = vi.fn();
    const writer = new IssueWriter({ call, issueKey: () => 'WEB-3', onIssue: vi.fn(), onChange: vi.fn() });
    const spec = (id: string): WriteSpec => ({
      tool: 'add_comment', args: { body: 'hi', request_id: id }, label: 'Posting', summary: 'added',
      applied: (issue) => issue.comments.some((c) => c.id === id), onSaved,
    });
    await expect(writer.write(spec('req-1'))).resolves.toBe(false);
    expect(writer.unconfirmed).not.toBeNull();
    await expect(writer.write(spec('req-2'))).resolves.toBe(false);
    expect(call).toHaveBeenCalledTimes(2);
    await expect(writer.check()).resolves.toBe(true);
    expect(onSaved).toHaveBeenCalledOnce();
    expect(writer.unconfirmed).toBeNull();
  });
});
