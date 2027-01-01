// The exact place of an event: "Betahaus, Rudi-Dutschke-Str. 23, 10969 Berlin", or a room, as the organizer writes it.
// It is optional everywhere. An organizer who shows the address only to people who register gives none in the feed, and then
// the site has none either: nothing here looks for it elsewhere.
import { countryOf, isRegion, nameOf } from './geo.js';

const NONE = /^(tb[ad]|(lugar )?por (decidir|definir|confirmar|anunciar)|a definir|(lieu )?à (définir|confirmer)|wird noch .*|noch offen|to be (announced|determined|confirmed|decided)|online|virtual(ly)?|remote|zoom|google meet|discord|(address|location|venue)\b.*\b(rsvp|regist\w+|approv\w+|sign\w*|announced|shared|sent|tb[ad])\b.*|(register|rsvp|sign up|see|check)\b.*)$/i;
const parts = (s) => s.split(',').map((p) => p.trim()).filter(Boolean);
const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');

const bare = (part) => plain(part.split(' ').filter((w) => !/\d/.test(w)).join(' ')); // "MA 02116" is "ma"

// Meetup and Luma repeat the city, the state and the country after an address that has them: "..., Boston, MA 02116, USA, Boston, MA, us".
function once(text, country) {
  const kept = [];
  for (const part of parts(text)) {
    if (!kept.some((k) => plain(k) === plain(part) || (isRegion(part, country) && bare(part) && bare(k) === bare(part)))) kept.push(part);
  }
  const land = kept.findIndex((p, i) => i > 1 && countryOf(p));
  const rest = land < 0 ? [] : kept.slice(land + 1);
  return (rest.every((p) => (isRegion(p, country) || /^[A-Z]{2,3}$/.test(p) || kept.slice(0, land).some((k) => plain(k).includes(plain(p)))) && !countryOf(p)) && land > 0 ? kept.slice(0, land + 1) : kept).join(', ');
}

// What a source or the form gives as the place, without what is no address, or '' when it says no more than the city.
export function cleanAddress(given, country = '') {
  if (typeof given !== 'string') return '';
  const clean = given.replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/&amp;/g, '&')
    .replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, ' ').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, ' ')
    .replace(/(?:\+|\b00)\d[\d\s().-]{6,}\d|\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, ' ') // phone numbers
    .replace(/ \| /g, ', ').replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').replace(/ ,/g, ',').replace(/^[\s,;:|–-]+|[\s,;:|–-]+$/g, '')
    .replace(/, ([a-z]{2})$/i, (end, code) => { // Meetup writes "us", Luma "US"
      const name = nameOf(code.toUpperCase());
      return code === code.toLowerCase() || name === country ? `, ${name}` : end;
    });
  const text = once(clean, country);
  // A channel in a chat, and several places in one line, of which nobody knows which one counts.
  if (!/\p{L}/u.test(text) || NONE.test(text) || /^tb[ad]\b/i.test(text) || /#[a-z\d]|\bchannels?\b/i.test(text) || /[;|]/.test(text)) return '';
  const [first, ...rest] = parts(text);
  const number = /^\d{1,4}[a-z]?$/i.test(first) && !rest.every((p) => isRegion(p, country)); // "300, Royal Victoria Place"
  if (!number && isRegion(first, country) && !rest.some((p) => !isRegion(p, country) && /\d/.test(p))) return '';
  return text.length > 200 ? '' : text; // cut in the middle, it could lead somewhere else
}

// The address so that it can stand alone and a map finds it: "CARL S03" is "CARL S03, Aachen, Germany".
export function fullAddress({ address, city, country }) {
  if (!address) return '';
  const town = plain(String(city || '').split(',')[0]);
  if (isRegion(parts(address).at(-1), country) || (town && plain(address).includes(town))) return address;
  return [address, city, country].filter(Boolean).join(', ');
}

// A search on a map, as a plain link. The site loads nothing from there.
export const mapLink = (address) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: address })}`;

// The new address for a row on the site, given its event from a source, or null when it stays. own: the source has the event under the row's own page.
export function addressChange(row, e, r, { own = false, copy = false } = {}) {
  const has = row.address || '';
  // Whether the event belongs here is settled for a row on the site, so only a doubt about the event or its place counts.
  const doubt = r.unsure && (!own || copy || /online/.test(r.unsure));
  if (row.via !== 'auto' || !row.id || doubt || e.address === has) return null;
  if (!e.address) {
    // Taken out of the calendar it came from, for example to show it only to guests. A city that did not say more never had one.
    return has && own && r.utcDay && !r.byHand && row.source === e.source ? '' : null;
  }
  if (row.online && !row.city && !row.country) return null;
  // Two sources may write one address in two ways, so only the row's own calendar, or a person, changes one.
  if (!has) return own || r.checked || !copy ? e.address : null;
  return r.checked || (own && !r.byHand && !copy && row.source === e.source) ? e.address : null;
}
