// What an address of /embed asks for. People write it by hand, so a city, a country and an organizer are found by the names that
// the search and the short links know: "nyc", "Gothenburg", "Cambridge, MA", "stair". Everything else that an address of the
// calendar can have, such as type= and endorsedBy=, works here too.
import { eventPasses, feedQuery, isOnlineOnly, parseFilters } from './calendar.js';
import { nearPlace, placeOf, suggest, suggestAreas, suggestCountries } from './geo.js';
import { countryName, placeKey, placeName, placesIn } from './places.js';
import { slug } from './series.js';
import ORGS from '../orgs.js';

const text = (v) => String([].concat(v ?? '')[0]).trim();
const spotsOf = (e) => (isOnlineOnly(e) ? [] : e.places?.length ? e.places : [e]);
const keyOf = (spot) => placeKey(`p:${spot.country}|${spot.city}`);

// A country by any of its names, or '' when there is none of that name.
function landOf(typed, events) {
  const name = countryName(typed);
  return events.find((e) => slug(e.country) === slug(name))?.country || suggestCountries(name, 1)[0] || '';
}

// The places of a typed city, as in the addresses of the calendar. Several when two cities share the name: Cambridge in the UK and
// in the USA. [] when no city or region has it.
function citiesOf(typed, country, events) {
  const spots = events.flatMap(spotsOf).filter((s) => s.city && (!country || s.country === country));
  const named = spots.filter((s) => slug(s.city) === slug(typed));
  if (named.length) return [...new Set(named.map(keyOf))];
  const end = country && `, ${country}`;
  // The search also finds the beginning of a name. Here only a whole one counts, so that a mistake is not taken for another city.
  const city = placeOf(typed, country) && suggest(typed, 50).find((c) => c.name.endsWith(end));
  if (city) {
    const here = spots.filter((s) => (s.at || []).flat().join() === `${city.lat},${city.lon}`);
    return here.length ? [...new Set(here.map(keyOf))] : [`p:${city.name.split(', ').at(-1)}|${city.name.split(', ')[0]}`];
  }
  const area = (!country || country === 'USA') && suggestAreas(typed)[0];
  return area ? [`r:USA|${area}`] : [];
}

// Gives { pass(event), places, named, org, endorser, calendar }, or { unknown } with the parameter that nothing is known for.
// places: what the list is limited to, as in an address of the calendar. named: their names come from our own lists, and not from
// the address, where anyone can write anything. calendar: the query of the same view there.
export function embedView(query, events) {
  const f = parseFilters({ ...query, org: text(query.org), place: text(query.place) }, events);
  const [city, country, org] = ['city', 'country', 'org'].map((k) => text(query[k]));
  const land = country && landOf(country, events);
  if (country && !land) return { unknown: 'country' };
  const cities = city ? citiesOf(city, land, events) : [];
  if (city && !cities.length) return { unknown: 'city' };
  if (f.place && !placesIn(f.place).every((p) => p === '@online' || /^[cspr]:./.test(p) || nearPlace(p))) return { unknown: 'place' };

  // A group such as "PauseAI CZ" has no filter of its own in the calendar, but it may want its own events on its site.
  const known = !org || ORGS.some((o) => o.name === f.org) || events.some((e) => e.org === f.org);
  const host = known ? '' : events.find((e) => slug(e.host) === slug(org))?.host;
  if (!known && !host) return { unknown: 'org' };

  // "In Germany" is what is there. Online events come with it only when the address asks for them, as one copied from the calendar does.
  const incOnline = f.place && f.place !== '@online' ? ['all', 'region', 'worldwide'].includes(text(query.online)) : f.incOnline;
  const filters = { ...f, org: host ? '' : f.org, incOnline };
  const places = cities.length ? cities : land ? [`c:${land}`] : placesIn(f.place);
  const inCity = (e) => cities.some((p) => (p.startsWith('r:') ? (e.areas || []).includes(placeName(p)) : spotsOf(e).some((s) => keyOf(s) === p)));
  return {
    pass: (e) => eventPasses(e, filters) && (!host || slug(e.host) === slug(host))
      && (cities.length ? inCity(e) : !land || spotsOf(e).some((s) => s.country === land)),
    places, named: !!(cities.length || land), org: host || filters.org, endorser: f.endorser,
    calendar: feedQuery({ ...f, org: filters.org, place: places.join(';') }),
  };
}
