// Guard: no hardcoded English interface text in .svelte files, valid
// allow-list entries, and locale key parity across messages/*.json.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/lib/i18n-locales';

const ROOT = join(__dirname, '..', '..');
const SRC = join(ROOT, 'src');
const SKIP_DIRS = ['src/lib/paraglide', 'node_modules'];
const ALLOWLIST_DIR = join(__dirname, 'i18n-allowlist');
const allowlist: Record<string, string> = Object.assign(
  {},
  ...readdirSync(ALLOWLIST_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(ALLOWLIST_DIR, f), 'utf8')).files as Record<string, string>),
);
const settings = JSON.parse(readFileSync(join(ROOT, 'project.inlang', 'settings.json'), 'utf8'));
const pathPatterns: string[] = [settings['plugin.inlang.messageFormat'].pathPattern].flat();
const messageKeys = (pattern: string, locale: string) =>
  Object.keys(JSON.parse(readFileSync(join(ROOT, pattern.replace('{locale}', locale)), 'utf8'))).filter((k) => k !== '$schema').sort();

function svelteFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = relative(ROOT, path);
    if (SKIP_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`))) continue;
    if (statSync(path).isDirectory()) svelteFiles(path, out);
    else if (name.endsWith('.svelte')) out.push(rel);
  }
  return out;
}

const blank = (s: string) => s.replace(/[^\n]/g, ' ');

function blankExpressions(source: string, onLiteral?: (text: string, index: number) => void): string {
  let out = '', depth = 0, quote: string | null = null, literalStart = -1;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (depth === 0) { if (c === '{') { depth = 1; out += ' '; } else out += c; continue; }
    if (quote) {
      if (c === '\\') { out += source[i + 1] === '\n' ? ' \n' : '  '; i++; continue; }
      if (c === quote) { quote = null; onLiteral?.(source.slice(literalStart + 1, i), literalStart); }
    } else if (c === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i), stop = end === -1 ? source.length : end;
      out += ' '.repeat(stop - i); i = stop - 1; continue;
    } else if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2), stop = end === -1 ? source.length : end + 2;
      out += blank(source.slice(i, stop)); i = stop - 1; continue;
    } else if (c === '"' || c === "'" || c === '`') { quote = c; literalStart = i; }
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    out += c === '\n' ? '\n' : ' ';
  }
  return out;
}

const WORD = /[A-Za-z]{2,}/;
const SENTENCE = /(^|[^A-Za-z-])[A-Z][a-z’']+(?: [A-Za-z’']+)+|^ ?[a-z]{3,}(?: [a-z]{2,})* ?$/;
const isUiLiteral = (text: string) => {
  const plain = text.replace(/\$\{[^}]*\}/g, ' ').trim();
  return plain.includes(' ') || /^ /.test(text) ? SENTENCE.test(text.replace(/\$\{[^}]*\}/g, '')) && !/[:=;]|\b(?:px|rem|var|calc)\b|\/\//.test(plain) : false;
};
const TEXT_ATTRS = /\s(?:placeholder|aria-label|aria-description|title|alt|label)=(?:"([^"]*)"|'([^']*)')/g;
const TOAST = /\btoast(?:\.\w+)?\(\s*(['"`])((?:(?!\1).)*[A-Za-z]{2,}(?:(?!\1).)*)\1/g;

export type Finding = { line: number; text: string };

export function findHardcoded(source: string): Finding[] {
  const ignored = new Set(source.split('\n').flatMap((l, i) => (/i18n-ignore/.test(l) ? [i + 1] : [])));
  const findings: Finding[] = [];
  const add = (index: number, text: string, within: string) => {
    const line = within.slice(0, index).split('\n').length;
    if (!ignored.has(line)) findings.push({ line, text: text.replace(/\s+/g, ' ').trim().slice(0, 80) });
  };
  for (const script of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    const offset = script.index! + script[0].indexOf('>') + 1;
    for (const t of script[1].matchAll(TOAST)) add(offset + t.index!, t[2], source);
  }
  let markup = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, blank);
  const literals: { text: string; index: number }[] = [];
  markup = blankExpressions(markup, (text, index) => literals.push({ text, index }));
  for (const l of literals) {
    const lineStart = markup.lastIndexOf('\n', l.index) + 1;
    if (!/\bkeywords=\{/.test(source.slice(lineStart, l.index)) && isUiLiteral(l.text)) add(l.index, l.text, markup);
  }
  for (const a of markup.matchAll(TEXT_ATTRS)) {
    const value = a[1] ?? a[2];
    if (WORD.test(value)) add(a.index!, value, markup);
  }
  const textOnly = markup.replace(/<[^>]*>/g, blank);
  for (const t of textOnly.matchAll(/[^\s<>][^<>\n]*/g)) {
    if (WORD.test(t[0]) && !/^&[a-z]+;$/.test(t[0].trim())) add(t.index!, t[0], textOnly);
  }
  return findings;
}

describe('i18n guard', () => {
  const files = svelteFiles(SRC);

  it('has no hardcoded English text in .svelte files and valid allow-list entries', () => {
    expect(files.length).toBeGreaterThan(100);
    const offenders: string[] = [];
    for (const file of files) {
      if (allowlist[file]) continue;
      for (const f of findHardcoded(readFileSync(join(ROOT, file), 'utf8'))) offenders.push(`${file}:${f.line}  ${JSON.stringify(f.text)}`);
    }
    expect(offenders, 'Move strings to messages/*.json or mark line i18n-ignore.').toEqual([]);
    for (const [file, reason] of Object.entries(allowlist)) {
      expect(files, `allow-listed file ${file} no longer exists`).toContain(file);
      expect(reason.trim().length, `allow-list entry ${file} needs a reason`).toBeGreaterThan(0);
    }
  });

  it('keeps message keys identical across locales with no duplicates and matching project.inlang', () => {
    const seen = new Map<string, string>();
    for (const pattern of pathPatterns) {
      const base = messageKeys(pattern, 'en');
      for (const locale of LOCALES) expect(messageKeys(pattern, locale), pattern.replace('{locale}', locale)).toEqual(base);
      for (const key of base) {
        expect(seen.get(key), `duplicate message ${key}`).toBeUndefined();
        seen.set(key, pattern);
      }
    }
    expect([...settings.locales].sort()).toEqual([...LOCALES].sort());
    expect(settings.baseLocale).toBe('en');
  });
});
