import { describe, expect, it } from 'vitest';
import { contrast, defaults, palette, parseBrand, themeStyle } from '@/lib/branding';
import { currentWorkspace } from '@/lib/components/app-shell/workspace';

describe('workspace branding', () => {
  it('resolves readable actions, type and semantic colours for extreme inputs', () => {
    for (const dark of [false, true]) {
      for (const brand of ['#ffffff', '#000000', '#ffda62', '#1d64ff', '#00ff00', '#777777']) {
        for (const neutral of ['#ffffff', '#000000', '#ff0000', '#0000ff']) {
          const { tokens: t, ratio } = palette({ ...defaults, neutral, brand }, dark);
          expect(ratio).toBeGreaterThanOrEqual(4.5);
          for (const bg of [t.background, t.card, t.muted, t.secondary, t.accent]) {
            expect(contrast(bg, t.foreground)).toBeGreaterThanOrEqual(7);
            expect(contrast(bg, t.sub)).toBeGreaterThanOrEqual(5.5);
            expect(contrast(bg, t['muted-foreground'])).toBeGreaterThanOrEqual(4.6);
            for (const key of ['primary', 'red', 'orange', 'green', 'blue', 'iris', 'aqua', 'rose']) {
              expect(contrast(bg, t[key])).toBeGreaterThanOrEqual(4.65);
            }
          }
        }
      }
    }
  });

  it('allows only bounded values, keeps wordmarks out of CSS and normalizes hex', () => {
    for (const patch of [{ font: 'serif' }, { radius: '12' }, { brand: 'red' }, { name: ' ' },
      { image: 'data:image/svg+xml;base64,AAA', plate: '#123456' }, { neutral: '#fff;display:none' }]) {
      expect(parseBrand({ ...defaults, ...patch })).toBeNull();
    }
    expect(parseBrand({ ...defaults, brand: '#FFDA62', unrelated: 'value' })).toEqual(defaults);
    expect(themeStyle({ ...defaults, name: '</style><script>' })).not.toContain('<script>');
  });

  it('does not use a leaf load’s projects or Slack workspaces as shell identity', () => {
    const first = { id: 'a', slug: 'alpha', name: 'A', role: 'admin' as const, branding: defaults };
    const second = { ...first, id: 'b', slug: 'beta' };
    const data = { shellIdentity: { projects: [{ id: 'p', workspaceId: 'b', name: 'P', ticketKey: 'P' }], workspaces: [first] },
      workspaces: [{ teamId: 'slack' }], projects: [] };
    expect(currentWorkspace(data, {}, '/dashboard/settings/slack')).toBe(first);
    expect(currentWorkspace(data, { id: 'p' }, '/dashboard/projects/p')).toBeUndefined();
    data.shellIdentity.workspaces.push(second);
    expect(currentWorkspace(data, { id: 'p' }, '/dashboard/projects/p')).toBe(second);
    expect(currentWorkspace(data, { slug: 'alpha' }, '/dashboard/settings/branding/alpha')).toBe(first);
    expect(currentWorkspace(data, {}, '/dashboard')).toBeUndefined();
  });
});
