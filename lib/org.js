// Normalize messy organizer/source strings into a parent hosting organization.
const str = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const compact = (v) => str(v).toLowerCase().replace(/[^a-z0-9]+/g, '');

const AGGREGATORS = new Set([
  'allai.events',
  'aisafety.com/events',
  'aisafety.com/training',
  'lesswrong.com',
  'lesswrong events',
  'meetup.com',
  'luma.com',
  'indybay.org',
  'ai conference finder',
  'aiconferencefinder.com',
  'ai first summits',
  'ai conference finder, ethics and policy',
  'ai red team calendar',
  'ethics.ai',
  'ai pressroom',
  'allai.events ai governance',
]);

export function stripSourceSuffix(source) {
  return str(source).replace(/\s*\((?:Luma ICS|Meetup ICS|Google Calendar ICS|Luma|ICS)\)\s*$/i, '').trim();
}

export function isAggregator(name) {
  return AGGREGATORS.has(str(name).toLowerCase());
}

export function canonicalOrg(name) {
  const n = str(name);
  if (!n) return '';
  const l = n.toLowerCase();
  const c = compact(n);
  if (c.includes('firebell')) return 'Firebell';
  if (c.includes('pauseai') || c.startsWith('pauseia') || /^pause[\s-]?ia\b/.test(l)) return 'PauseAI';
  if (c.includes('controlai')) return 'ControlAI';
  if (c === 'stair' || c.includes('stoptheairace') || l.includes('stop the ai race')) return 'Stop The AI Race';
  if (c.startsWith('stopai') || /^stop ai\b/.test(l)) return 'Stop AI';
  if (c.startsWith('banrsi') || /^ban rsi\b/.test(l)) return 'Ban RSI';
  if (c === 'iaseai' || l.includes('international association for safe')) return 'IASEAI';
  if (c === 'bluedotimpact' || l === 'bluedot impact' || l === 'bluedot') return 'BlueDot Impact';
  if (l === 'cea' || l === 'centre for effective altruism' || l === 'center for effective altruism') return 'Centre for Effective Altruism';
  return n;
}

export function hostOrg(event) {
  const organizer = str(event && event.organizer);
  const source = str(event && event.source);
  if (compact(source).includes('firebell') || compact(organizer).includes('firebell')) return 'Firebell';
  if (organizer) return canonicalOrg(organizer);
  const cleaned = stripSourceSuffix(source);
  if (!cleaned || isAggregator(cleaned) || isAggregator(source)) return 'Other';
  return canonicalOrg(cleaned) || 'Other';
}

export function displayOrg(event) {
  const organizer = str(event && event.organizer);
  if (organizer) {
    if (compact(event && event.source).includes('firebell') && compact(organizer) === 'katja') return 'Firebell';
    return /^(stair|cea)$/.test(compact(organizer)) ? canonicalOrg(organizer) : organizer;
  }
  const host = hostOrg(event);
  return host === 'Other' ? '' : host;
}
