// Workspace identity. Change this record for installation defaults (see THEMING.md).
export const fonts = ['DM Sans', 'Manrope', 'Space Grotesk'] as const;
export const radii = [6, 12, 16] as const;
export interface Brand {
  brand: string;
  neutral: string;
  radius: typeof radii[number];
  font: typeof fonts[number];
  name?: string;
  image?: string;
  plate?: string;
}
export const defaults: Brand = {
  brand: '#ffda62', neutral: '#726e60', radius: 12, font: 'DM Sans',
};
export const mark = 'M1 4h30l-4 7H1zM10 13h10l-4 7H6zm-4 9h9l-4 7H2z';
export const fallbackName = 'Taller';

const hex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

// Reconstruct a small, closed record. Never interpolate a saved string into CSS.
export function parseBrand(input: unknown): Brand | null {
  if (!input || typeof input !== 'object') return null;
  const { brand, neutral, radius, font, name, image, plate } = input as Brand;
  if (!hex(brand) || !hex(neutral) || !radii.includes(radius) || !fonts.includes(font)) return null;
  if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 18 || /\p{Cc}/u.test(name))) return null;
  if (image !== undefined && (typeof image !== 'string' || image.length > 58000 || (image.length - 22) % 4 !== 0 ||
    !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(image) || !hex(plate))) return null;
  return { brand: brand.toLowerCase(), neutral: neutral.toLowerCase(), radius, font, ...(name && { name: name.trim() }), ...(image && { image, plate: plate?.toLowerCase() }) };
}

function rgb(color: string) {
  return [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
}
function mix(a: string, b: string, k: number) {
  const target = rgb(b);
  return '#' + rgb(a).map((v, i) => Math.round(v + k * (target[i] - v)).toString(16).padStart(2, '0')).join('');
}
export function luminance(color: string) {
  return rgb(color).reduce((sum, channel, i) => {
    const v = channel / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  }, 0);
}
export function contrast(a: string, b: string) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}

const families = {
  red: '#f77766', orange: '#f6b54f', green: '#59cea2', blue: '#70adff',
  iris: '#b19af6', aqua: '#6fced7', rose: '#e693b8',
};

// Map arbitrary project label/workflow colours to the closest solved ink.
export function swatch(color: string) {
  if (!hex(color)) return 'var(--muted-foreground)';
  const channels = rgb(color);
  if (Math.max(...channels) - Math.min(...channels) < 22) return 'var(--muted-foreground)';
  const unit = (values: number[]) => {
    const min = Math.min(...values), span = Math.max(...values) - min;
    return values.map(v => (v - min) / span);
  };
  const source = unit(channels);
  const distance = (c: string) => unit(rgb(c)).reduce((n, v, i) => n + (source[i] - v) ** 2, 0);
  const [key] = Object.entries(families).sort((a, b) => distance(a[1]) - distance(b[1]))[0];
  return 'var(--' + key + ')';
}

export function palette(t: Brand, dark: boolean) {
  const paper = dark ? '#ffffff' : '#000000';
  const gray = (n: number, k: number) => mix('#' + n.toString(16).padStart(2, '0').repeat(3), t.neutral, k);
  const background = dark ? gray(15, .045) : gray(249, .026);
  const card = dark ? gray(25, .063) : '#ffffff';
  const muted = dark ? gray(30, .067) : gray(248, .022);
  const secondary = dark ? gray(40, .08) : gray(238, .035);
  const border = dark ? gray(47, .082) : gray(225, .05);
  const backs = [background, card, muted, secondary];
  function fit(src: string, min: number, tint = 0) {
    for (let i = 0; i <= 100; i++) {
      const c = mix(src, paper, i / 100);
      if (backs.every(b => contrast(c, b) >= min) && (!tint || contrast(c, mix(card, c, tint)) >= min)) return c;
    }
    return paper;
  }
  const primary = fit(t.brand, 4.65, .12);
  const on = contrast('#000000', primary) > contrast('#ffffff', primary) ? '#000000' : '#ffffff';
  const accent = mix(card, primary, .105);
  backs.push(accent);
  const ink = fit(gray(dark ? 241 : 23, .035), 7);
  const sub = fit(gray(dark ? 193 : 68, .06), 5.5);
  const quiet = fit(gray(dark ? 153 : 96, .06), 4.6);
  const hues = Object.fromEntries(Object.entries(families).map(([key, src]) =>
    [key, fit(mix(src, t.brand, .077), 4.65, .1)]));
  const tokens: Record<string, string> = {
    background, card, muted, secondary, border, accent, primary, sub, ...hues,
    foreground: ink, 'card-foreground': ink, popover: card, 'popover-foreground': ink,
    'primary-foreground': on, ring: primary, 'muted-foreground': quiet,
    'secondary-foreground': ink, 'accent-foreground': ink, destructive: hues.red,
    input: dark ? gray(74, .1) : gray(186, .065),
    'status-backlog': quiet, 'status-todo': sub, 'status-in-progress': hues.orange,
    'status-in-review': hues.blue, 'status-done': hues.green,
    'chart-1': primary, 'chart-2': hues.blue, 'chart-3': hues.green, 'chart-4': hues.iris, 'chart-5': hues.red,
    sidebar: card, 'sidebar-foreground': ink, 'sidebar-border': border, 'sidebar-accent': accent,
    'sidebar-accent-foreground': ink, 'sidebar-primary': primary, 'sidebar-primary-foreground': on, 'sidebar-ring': primary,
    radius: t.radius + 'px', 'body-face': '"' + t.font + '", system-ui, sans-serif',
    'display-face': t.font === 'Space Grotesk' ? '"Manrope", sans-serif' : '"Space Grotesk", sans-serif',
  };
  return { tokens, ratio: contrast(on, primary), css: Object.entries(tokens).map(([k, v]) => '--' + k + ':' + v).join(';') };
}

// Only generated numbers, hex and known font names reach the head, including on SSR.
export function themeStyle(input: unknown) {
  const t = parseBrand(input) ?? defaults;
  return '<style>:root{' + palette(t, false).css + '}:root.dark{' + palette(t, true).css + '}</style>';
}
