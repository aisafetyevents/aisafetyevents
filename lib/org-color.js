// Color of an event: the hosting organization's primary color, adjusted so the text on it can be read.
// Known colors are in orgs.js. Any other name gets a stable fallback from the name itself.
import ORGS from '../orgs.js';

const KNOWN = Object.fromEntries(ORGS.filter((o) => o.color).map((o) => [o.name, o.color]));
const INK = '#1f1f1f';
const WHITE = '#ffffff';
const DARK_INK = '#e3e3e3';
const PAGE = { light: '#ffffff', dark: '#131314' };

const hexOf = (h) => {
  const s = String(h || '').replace('#', '');
  const full = s.length === 3 ? [...s].map((c) => c + c).join('') : s;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
};
const toHex = (rgb) => `#${rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;
const lum = (h) => hexOf(h).map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const mix = (a, b, t) => toHex(hexOf(a).map((c, i) => c + (hexOf(b)[i] - c) * t));

const hsl = (h, s, l) => {
  s /= 100; l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
  };
  return toHex([f(0), f(8), f(4)].map((x) => x * 255));
};

export function fallbackColor(name) {
  let h = 0;
  for (const c of String(name || 'Other')) h = (h * 33 + c.charCodeAt(0)) >>> 0;
  return hsl(h % 360, 42, 38);
}

const compact = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
// PauseAI chapters such as PauseAI UK belong to that movement and share its color.
export function knownColor(name) {
  if (KNOWN[name]) return KNOWN[name];
  const c = compact(name);
  if (c.includes('pauseai') || c.startsWith('pauseia')) return KNOWN['PauseAI Global'] || KNOWN['PauseAI US'] || '';
  return '';
}
export const sourceColor = (name) => knownColor(name) || fallbackColor(name);

function pair(fill, ink) {
  const white = contrast(fill, WHITE);
  const dark = contrast(fill, ink);
  if (white >= 4.5 && white >= dark) return { fill, on: WHITE };
  if (dark >= 4.5) return { fill, on: ink };
  return null;
}

export function paint(name, dark = false) {
  const ink = dark ? DARK_INK : INK;
  const source = sourceColor(name);
  let got = pair(source, ink);
  for (let t = 0.08; !got && t <= 0.8; t += 0.08) {
    got = pair(mix(source, '#000000', t), ink) || pair(mix(source, '#ffffff', t), ink);
  }
  if (!got) got = dark ? { fill: '#8ab4f8', on: '#062e6f' } : { fill: '#0b57d0', on: WHITE };
  const page = dark ? PAGE.dark : PAGE.light;
  let line = source;
  for (let t = 0; contrast(line, page) < 3 && t <= 0.85; t += 0.1) line = mix(source, dark ? '#ffffff' : '#000000', Math.min(1, t + 0.1));
  return { ...got, line, source, verified: Boolean(knownColor(name)) };
}

export function paintStyle(name, dark = false) {
  const p = paint(name, dark);
  return `--c:${p.fill};--on:${p.on};--mark:${p.line}`;
}
