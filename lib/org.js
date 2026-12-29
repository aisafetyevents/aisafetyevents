// Normalize messy organizer/source strings into a parent hosting organization.
import { groupPlaces, onlineFrom } from './geo.js';
import { countryName } from './places.js';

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
  'ai conference finder, ethics and policy',
  'ethics.ai',
  '80,000 hours events',
  'ai protest tracker',
]);

export function stripSourceSuffix(source) {
  return str(source).replace(/\s*\((?:Luma ICS|Meetup ICS|Google Calendar ICS|Luma|ICS)\)\s*$/i, '').trim();
}

export function isAggregator(name) {
  return AGGREGATORS.has(str(name).toLowerCase());
}

// PauseAI US is an organization of its own. The groups in all other countries count as PauseAI Global.
const PAUSE = 'PauseAI Global';
const PAUSE_US = 'PauseAI US';
export const PAUSE_BOTH = [PAUSE, PAUSE_US];
const inUSA = (place) => place.country === 'USA';

// An event by plain "PauseAI", or by a group whose name has no place we know: the event's own place decides, then the
// chapter in its title, then the calendar it came from.
function pauseOrg(name, event) {
  if (/global/i.test(name) || groupPlaces(name).length) return canonicalOrg(name);
  const country = countryName(event.country);
  if (country) return country === 'USA' ? PAUSE_US : PAUSE;
  const chapter = onlineFrom({ host: '', title: str(event.title) });
  if (chapter.length) return chapter.some(inUSA) ? PAUSE_US : PAUSE;
  const source = canonicalOrg(stripSourceSuffix(event.source));
  return PAUSE_BOTH.includes(source) ? source : PAUSE;
}

export function canonicalOrg(name) {
  const n = str(name);
  if (!n) return '';
  const l = n.toLowerCase();
  const c = compact(n);
  if (c.includes('firebell')) return 'Firebell';
  if (c.includes('pauseai') || c.startsWith('pauseia') || /^pause[\s-]?ia\b/.test(l)) return groupPlaces(n).some(inUSA) ? PAUSE_US : PAUSE;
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
  const cleaned = stripSourceSuffix(source);
  if (!organizer && (!cleaned || isAggregator(cleaned) || isAggregator(source))) return 'Other';
  const org = canonicalOrg(organizer || cleaned) || 'Other';
  return PAUSE_BOTH.includes(org) ? pauseOrg(organizer || cleaned, event) : org;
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
