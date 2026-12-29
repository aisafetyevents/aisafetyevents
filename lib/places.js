// One name per place, and no place for an event that is only online.

// Other spellings the sources use, by the name the site shows.
const CITIES = {
  'New York': ['New York City', 'NYC', 'New York, NY', 'New York, New York', 'New York City, NY'],
  Montreal: ['Montréal', 'Montreal, QC', 'Montréal, QC'],
  'Washington, DC': ['Washington', 'Washington DC', 'Washington D.C.', 'Washington, D.C.', 'Washington, D.C', 'DC', 'D.C.'],
  'San Francisco': ['SF', 'San Francisco, CA'],
};
const COUNTRIES = {
  USA: ['US', 'U.S.', 'U.S.A.', 'United States', 'United States of America'],
  UK: ['U.K.', 'United Kingdom', 'Great Britain', 'England', 'Scotland', 'Wales'],
  'Czech Republic': ['Czechia'],
  Netherlands: ['The Netherlands'],
  Türkiye: ['Turkey', 'Turkiye'],
  'United Arab Emirates': ['UAE', 'U.A.E.'],
  'Hong Kong': ['Hong Kong SAR China', 'Hong Kong SAR'],
  Macao: ['Macao SAR China', 'Macau'],
};
const invert = (names) => Object.fromEntries(Object.entries(names).flatMap(([name, others]) => others.map((o) => [o.toLowerCase(), name])));
const CITY = invert(CITIES);
const COUNTRY = invert(COUNTRIES);

export const cityName = (city) => CITY[String(city || '').trim().toLowerCase()] || String(city || '').trim();
export const cityIn = (city, country) => (country && country !== 'USA' && cityName(city) === 'Washington, DC' ? String(city).trim() : cityName(city));
export const countryName = (country) => COUNTRY[String(country || '').trim().toLowerCase()] || String(country || '').trim();

// "c:USA", "s:USA|California", "r:USA|Southern California" or "p:USA|New York", as in links, saved choices and calendar subscriptions. Old ones may have an old name.
// Several places have ";" between them: "s:USA|California;s:USA|Georgia".
export const placesIn = (place) => String(place || '').split(';').map((p) => p.trim()).filter(Boolean);
export const placeKey = (place) => [...new Set(placesIn(place).slice(0, 50).map(onePlace))].join(';');
function onePlace(p) {
  if (p.startsWith('c:')) return 'c:' + countryName(p.slice(2));
  if (p.startsWith('s:')) return `s:${countryName(p.slice(2).split('|')[0])}|${p.split('|').slice(1).join('|').trim()}`;
  if (!p.startsWith('p:')) return p;
  if (p === 'p:USA|Bay Area') return 'r:USA|Bay Area'; // a region since 28 December 2026, and a city before
  const [country, ...city] = p.slice(2).split('|');
  return `p:${countryName(country)}|${cityIn(city.join('|'), countryName(country))}`;
}

// The name alone: "New York" is the city, "New York State" the state.
export function placeName(place) {
  const name = place.slice(2).split('|').pop();
  return place.startsWith('s:') && /^(New York|Washington)$/.test(name) ? `${name} State` : name;
}

// "California", "California and Georgia" or "Berlin, Munich and Stuttgart".
export const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '');

// The spellings that placeKey knows, for the page: { "new york city": "New York" }.
export const PLACE_NAMES = { cities: CITY, countries: COUNTRY };

// Rows often carry the city or country of the group behind an online event. Without a city nobody can go there, and a
// "call" is a call wherever its hosts live. Conferences and courses keep their city: people can come or join online.
const REMOTE = /\b(calls?|online|virtual|webinar|zoom|discord)\b/i;
export function isRemote(e) {
  return e.online === true && (!e.city || (REMOTE.test(e.title) && ['Talk', 'Meetup', 'Action', 'Other'].includes(e.type)));
}

export function placed(e) {
  if (isRemote(e)) return { ...e, city: '', country: '' };
  const country = countryName(e.country);
  return { ...e, city: cityIn(e.city, country), country };
}
