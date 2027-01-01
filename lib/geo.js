// Where cities are, for "events within 50 km of Berlin". Everything is looked up in lib/cities.js, so what a visitor types
// goes to no other service.
import CITIES from './cities.js';
import { cityIn, cityName, countryName, PLACE_NAMES, placesIn } from './places.js';

// Places in the listings that the list does not have, or has under another name.
const EXTRA = {
  'USA|New York': [40.71, -74.01], 'USA|Washington, DC': [38.9, -77.04], 'USA|Bay Area': [37.6, -122.2],
  'UK|Somerset': [51.1, -2.9], 'Denmark|Brøndby': [55.65, 12.42], 'Denmark|Humlebæk': [55.96, 12.53], 'Czech Republic|Hostačov': [49.83, 15.5],
  'USA|Oakland, PA': [40.44, -79.96], 'USA|Milford, NH': [42.83, -71.65], // a part of Pittsburgh, and a small town
};

const letters = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "St. Louis" and "Saint Louis" are one name: the list has some cities one way and some the other.
const plain = (s) => letters(s).replace(/^st (?=.)/, 'saint ');

// Other names people type for a country. The spellings that sources use are in lib/places.js.
const ALSO = {
  USA: ['America'], UK: ['Britain', 'Northern Ireland'], Netherlands: ['Holland', 'Nederland'], Germany: ['Deutschland'],
  Spain: ['España'], Switzerland: ['Schweiz', 'Suisse', 'Svizzera'], Austria: ['Österreich'], Sweden: ['Sverige'], Norway: ['Norge'],
  Denmark: ['Danmark'], Finland: ['Suomi'], Belgium: ['België', 'Belgique'], Italy: ['Italia'], Poland: ['Polska'], Brazil: ['Brasil'],
  Japan: ['Nihon', '日本'], China: ['中国'], Taiwan: ['台灣', '台湾'], 'South Korea': ['한국'], 'Côte d’Ivoire': ['Ivory Coast'],
  'Myanmar (Burma)': ['Burma'], 'Congo - Kinshasa': ['DR Congo', 'Democratic Republic of the Congo'],
};

// Cities that lib/cities.js has under a name that few visitors know: the name on the right is shown, and both are found.
const SHOWN = {
  'Germany|Köln': 'Cologne', 'Germany|Nürnberg': 'Nuremberg', 'Switzerland|Genève': 'Geneva', 'Ireland|Gaillimh': 'Galway', 'Ireland|Luimneach': 'Limerick', 'Greece|Irákleion': 'Heraklion', 'Greece|Pátra': 'Patras',
  'Canada|Québec': 'Quebec City', 'Panama|Panamá': 'Panama City', 'Kazakhstan|Nur-Sultan': 'Astana', 'Mongolia|Ulan Bator': 'Ulaanbaatar',
};

// Other names for a city. The name on the right of the bar is the one in lib/cities.js or lib/places.js.
const ALSO_CITY = {
  'Germany|Munich': ['München'], 'Germany|Hannover': ['Hanover'], 'Austria|Vienna': ['Wien'],
  'Sweden|Göteborg': ['Gothenburg'], 'Denmark|Copenhagen': ['København'], 'Denmark|Århus': ['Aarhus'], 'Belgium|Gent': ['Ghent'], 'Belgium|Brussels': ['Bruxelles', 'Brussel'], 'UK|Royal Tunbridge Wells': ['Tunbridge Wells'],
  'Netherlands|The Hague': ['Den Haag'], 'Switzerland|Luzern': ['Lucerne'], 'Switzerland|Bern': ['Berne'], 'Portugal|Porto': ['Oporto'], 'Portugal|Lisbon': ['Lisboa'],
  'Spain|Zaragoza': ['Saragossa'], 'Italy|Rome': ['Roma'], 'Italy|Milan': ['Milano'], 'Poland|Kraków': ['Cracow'], 'Poland|Warsaw': ['Warszawa'],
  'Czech Republic|Prague': ['Praha'], 'Ukraine|Kyiv': ['Kiev'], 'India|Bengaluru': ['Bangalore'], 'India|Mumbai': ['Bombay'], 'India|Kolkata': ['Calcutta'],
  'India|Chennai': ['Madras'], 'China|Beijing': ['Peking'], 'Vietnam|Ho Chi Minh City': ['Saigon', 'Ho Chi Minh', 'HCMC'], 'USA|New York': ['NYC', 'New York City'],
  'Switzerland|Sankt Gallen': ['St. Gallen'], 'Switzerland|Biel/Bienne': ['Biel', 'Bienne'], 'Austria|Klagenfurt am Wörthersee': ['Klagenfurt'],
  'Germany|Frankfurt am Main': ['Frankfurt'], 'Germany|Braunschweig': ['Brunswick'], 'Germany|Konstanz': ['Constance'], 'Germany|Garching bei München': ['Garching'],
  'Belgium|Brugge': ['Bruges'], 'Belgium|Antwerpen': ['Antwerp', 'Anvers'], 'Belgium|Leuven': ['Louvain'], 'Netherlands|’s-Hertogenbosch': ['Den Bosch'],
  'Spain|Sevilla': ['Seville'], 'Spain|Palma': ['Palma de Mallorca', 'Mallorca', 'Majorca'], 'Spain|A Coruña': ['La Coruña', 'Corunna'],
  'Spain|Donostia / San Sebastián': ['San Sebastián', 'Donostia'], 'Spain|Gasteiz / Vitoria': ['Vitoria', 'Vitoria-Gasteiz'],
  'Italy|Padova': ['Padua'], 'Italy|Mantova': ['Mantua'], 'Italy|Siracusa': ['Syracuse'], 'Italy|Trento': ['Trent'], 'France|Dunkerque': ['Dunkirk'], 'France|Reims': ['Rheims'],
  'France|Lyon': ['Lyons'], 'France|Marseille': ['Marseilles'], 'Luxembourg|Luxembourg': ['Luxembourg City'], 'Denmark|Helsingør': ['Elsinore'],
  'UK|Newcastle upon Tyne': ['Newcastle'], 'UK|Kingston upon Hull': ['Hull'], 'UK|Stoke-on-Trent': ['Stoke'], 'UK|Southend-on-Sea': ['Southend'],
  'Poland|Gdańsk': ['Danzig'], 'Romania|Cluj-Napoca': ['Cluj'], 'Romania|Bucharest': ['București'], 'Moldova|Chisinau': ['Kishinev'], 'Greece|Thessaloníki': ['Salonica'],
  'Ukraine|Lviv': ['Lvov'], 'Ukraine|Kharkiv': ['Kharkov'], 'Ukraine|Odessa': ['Odesa'], 'Israel|Tel Aviv': ['Tel Aviv-Yafo'], 'Israel|Beersheba': ['Beer Sheva'],
  'Morocco|Marrakesh': ['Marrakech'], 'Morocco|Fès': ['Fez'], 'India|Allahābād': ['Prayagraj'], 'India|Vadodara': ['Baroda'], 'India|Varanasi': ['Benares'],
  'India|Puducherry': ['Pondicherry'], 'India|Mysore': ['Mysuru'], 'India|Mangalore': ['Mangaluru'], 'India|Cochin': ['Kochi'], 'India|Kozhikode': ['Calicut'],
  'India|Visakhapatnam': ['Vizag'], 'India|Gurgaon': ['Gurugram'], 'India|Pune': ['Poona'], 'India|Thiruvananthapuram': ['Trivandrum'], 'Bangladesh|Chittagong': ['Chattogram'],
  'Myanmar (Burma)|Yangon': ['Rangoon'], 'China|Xi’an': ['Xian'], 'China|Guangzhou': ['Canton'], 'China|Nanjing': ['Nanking'], 'South Korea|Busan': ['Pusan'],
  'Vietnam|Hanoi': ['Ha Noi'], 'Indonesia|Yogyakarta': ['Jogjakarta'], 'Malaysia|George Town': ['Penang'], 'Philippines|Cebu City': ['Cebu'], 'Philippines|Makati City': ['Makati'],
  'Mexico|Mexico City': ['CDMX', 'Ciudad de México'], 'Peru|Cusco': ['Cuzco'], 'Brazil|Rio de Janeiro': ['Rio'], 'USA|The Bronx': ['Bronx'],
  'USA|Washington, DC': ['DC', 'Washington'], 'USA|San Francisco': ['SF'], 'USA|Los Angeles': ['LA'], 'USA|Philadelphia': ['Philly'],
};

// "Muenster" and "Goeteborg", as people write them without the letters of their keyboard.
const SPELLED_OUT = new Set(['Germany', 'Austria', 'Switzerland', 'Sweden', 'Finland', 'Denmark', 'Norway']);
const OUT = { ä: 'ae', ö: 'oe', ü: 'ue', å: 'aa', ø: 'oe' };
const spelledOut = (name, country) => (SPELLED_OUT.has(country) && /[äöüåø]/i.test(name) ? [name.toLowerCase().replace(/[äöüåø]/g, (c) => OUT[c])] : []);

// An area that people search for as if it were a city. In the list it stands where a city of that many people would.
const BAY_AREA = { name: 'Bay Area', state: 'CA', country: 'USA', lat: 37.6, lon: -122.2, size: 860, key: 'bay area', also: ['sf bay area', 'san francisco bay area'] };

// The states of the USA, by the code in lib/cities.js. Washington, DC stands beside them, as one city.
const STATES = Object.fromEntries(('AK Alaska;AL Alabama;AR Arkansas;AZ Arizona;CA California;CO Colorado;CT Connecticut;DE Delaware;FL Florida;GA Georgia;HI Hawaii;'
  + 'IA Iowa;ID Idaho;IL Illinois;IN Indiana;KS Kansas;KY Kentucky;LA Louisiana;MA Massachusetts;MD Maryland;ME Maine;MI Michigan;MN Minnesota;MO Missouri;'
  + 'MS Mississippi;MT Montana;NC North Carolina;ND North Dakota;NE Nebraska;NH New Hampshire;NJ New Jersey;NM New Mexico;NV Nevada;NY New York;OH Ohio;OK Oklahoma;'
  + 'OR Oregon;PA Pennsylvania;RI Rhode Island;SC South Carolina;SD South Dakota;TN Tennessee;TX Texas;UT Utah;VA Virginia;VT Vermont;WA Washington;WI Wisconsin;'
  + 'WV West Virginia;WY Wyoming').split(';').map((s) => [s.slice(0, 2), s.slice(3)]));

// Regions that people look for besides states and cities. One with a state stands in that state's list, the others in that of the
// country. near is a point and the kilometres around it; south and north are the latitudes where a region ends.
const AREAS = [
  { name: 'Bay Area', country: 'USA', state: 'California', near: [BAY_AREA.lat, BAY_AREA.lon, 80], also: BAY_AREA.also },
  { name: 'Northern California', country: 'USA', state: 'California', south: 35.79, also: ['norcal', 'nor cal', 'north california'] },
  { name: 'Southern California', country: 'USA', state: 'California', north: 35.79, also: ['socal', 'so cal', 'south california'] },
  { name: 'Upstate New York', country: 'USA', state: 'New York', south: 41.35, also: [] },
  { name: 'DC area', country: 'USA', near: [38.9, -77.04, 60], also: ['dmv', 'washington dc area', 'washington area'] },
  { name: 'New England', country: 'USA', states: ['Connecticut', 'Maine', 'Massachusetts', 'New Hampshire', 'Rhode Island', 'Vermont'], also: [] },
  { name: 'Pacific Northwest', country: 'USA', states: ['Oregon', 'Washington'], also: ['pnw'] },
];
const inStates = (a, state) => (a.states ? a.states.includes(state) : !a.state || a.state === state);
const inArea = (a, country, state, at) => a.country === country && inStates(a, state)
  && (a.states ? true : !!at && (!a.near || distanceKm(at, a.near) <= a.near[2]) && !(at[0] < a.south) && !(at[0] >= a.north));

// The names of the regions that an event is in, from the places it has (eventPlaces) or its own.
export function areasOf(e, places = eventPlaces(e)) {
  const all = places.length ? places : [{ country: e.country, state: stateOf(e), at: pointsOf(e)[0] }];
  return AREAS.filter((a) => all.some((p) => inArea(a, p.country, p.state, p.at))).map((a) => a.name);
}

// The same for the group behind an online event. A group for a whole state is there for each region of it.
export const groupAreas = (f) => AREAS.filter((a) => (f.city ? inArea(a, f.country, f.state, f.at?.[0])
  : a.country === f.country && !!f.state && !!(a.state || a.states) && inStates(a, f.state))).map((a) => a.name);

const EXTRA_STATE = { 'New York': 'NY', 'Bay Area': 'CA' };

const regions = new Intl.DisplayNames(['en'], { type: 'region' });
export const nameOf = (code) => (code === 'US' ? 'USA' : code === 'GB' ? 'UK' : countryName(regions.of(code)));

let countries; // [{ name, keys }], by name
let all; // [{ name, state, country, lat, lon, size, key, also }], biggest first
let offered; // the same for the search, with the Bay Area among them
let byKey;
function load() {
  if (all) return;
  countries = Object.keys(CITIES).map(nameOf).sort((a, b) => a.localeCompare(b)).map((name) => {
    const spellings = Object.entries(PLACE_NAMES.countries).filter(([, to]) => to === name).map(([from]) => from);
    return { name, keys: [name, ...spellings, ...(ALSO[name] || [])].map(plain) };
  });
  all = Object.entries(CITIES).flatMap(([code, text]) => {
    const country = nameOf(code);
    return text.split(';').map((line) => {
      const [listed, state, lat, lon, size] = line.split('|');
      const name = SHOWN[`${country}|${listed}`] || cityIn(listed, country);
      const others = state && !['NY', 'DC', 'CA', 'PA'].includes(state) ? [] : ALSO_CITY[`${country}|${name}`] || [];
      const also = [...(name === listed ? [] : [listed]), ...others, ...spelledOut(name, country)].map(plain);
      return { name, state, country, lat: Number(lat), lon: Number(lon), size: Number(size), key: plain(name), also };
    });
  }).sort((a, b) => b.size - a.size);
  offered = [...all, BAY_AREA].sort((a, b) => b.size - a.size);
  byKey = new Map();
  for (const c of all) for (const key of new Set([c.key, ...c.also])) byKey.set(key, [...(byKey.get(key) || []), c]);
}

// One city of several, as in "Berkeley and London": that is the London in the UK, not the small one in Ohio.
function partOf(name, country) {
  const known = byKey.get(plain(cityName(name))) || [];
  const here = known.find((c) => c.country === country);
  return here && here.size * 50 < known[0].size ? known[0] : here || known[0];
}

// The state of an event in the USA, or nothing where it is not known: then the city stands in the list by itself.
export function stateOf(e) {
  if (e.country !== 'USA' || !e.city) return '';
  load();
  for (const part of [String(e.city), ...String(e.city).split(/ and | & |\//)]) {
    const [name, code] = part.replace(/\(.*?\)/g, '').split(',').map((s) => s.trim());
    if (cityName(part) === 'Washington, DC') return '';
    if (STATES[(code || '').toUpperCase()]) return STATES[code.toUpperCase()];
    if (EXTRA_STATE[cityName(name)]) return STATES[EXTRA_STATE[cityName(name)]];
    const itself = Object.values(STATES).find((s) => plain(s) === plain(code || name));
    if (itself) return itself;
    const city = partOf(name, 'USA');
    if (city?.country === 'USA') return STATES[city.state] || '';
  }
  return '';
}

// Words in the names of groups that are also a place: "Reading Group", Lens Academy, the surname Jordan, Georgia State University, New Brunswick.
const NOT_A_PLACE = new Set(['reading', 'mobile', 'nice', 'orange', 'enterprise', 'independence', 'victoria', 'split', 'best', 'of',
  'jordan', 'chad', 'georgia', 'washington', 'cambridge', 'brunswick', 'hull', 'canton', 'stoke']);
const SHORT = { UK: 'UK', US: 'USA', USA: 'USA', CZ: 'Czech Republic', CH: 'Switzerland' };
let groupWords; // spelling: [{ country, state, code, city, at }]
function loadGroupWords() {
  if (groupWords) return;
  load();
  groupWords = new Map();
  const add = (word, place) => { if (word.length > 3 && !NOT_A_PLACE.has(word)) groupWords.set(word, [...(groupWords.get(word) || []), place]); };
  // Only cities of 100000 or more people: the names of smaller ones are too often a word or a surname.
  for (const c of all) {
    if (c.size < 100) continue;
    const place = { country: c.country, city: c.name, at: [point(c)], size: c.size, ...(c.country === 'USA' && STATES[c.state] ? { state: STATES[c.state], code: c.state } : {}) };
    for (const word of new Set([letters(c.name), c.key, ...c.also])) add(word, place);
  }
  // New York and Singapore are first of all cities; every other name of a state or country is that.
  for (const [code, state] of Object.entries(STATES)) if (!groupWords.has(plain(state))) add(plain(state), { country: 'USA', state, code });
  for (const c of countries) for (const word of c.keys) if (word.length > 3 && !NOT_A_PLACE.has(word)) groupWords.set(word, [{ country: c.name }]);
}

// Where a group is, by its own name: "PauseAI Sverige" is in Sweden, "ControlAI Wisconsin" in that state, "DC AI Safety Collective" in
// that city. Nothing is guessed: a name without a place, or with one that can be two places, gives [].
export function groupPlaces(name) {
  loadGroupWords();
  const words = String(name || '').split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  const found = [];
  for (let i = 0; i < words.length; i++) {
    for (let n = Math.min(4, words.length - i); n > 0; n--) {
      const text = words.slice(i, i + n).join(' ');
      // Short forms count only in capitals: "US" is a country, "us" is not.
      const short = n === 1 && text === text.toUpperCase() && text.length < 4
        && (SHORT[text] ? [{ country: SHORT[text] }] : (byKey.get(plain(text)) || []).filter((c) => c.also.includes(plain(text))).slice(0, 1)
          .map((c) => ({ country: c.country, city: c.name, at: [point(c)], ...(STATES[c.state] ? { state: STATES[c.state], code: c.state } : {}) })));
      const known = (short && short.length && short) || groupWords.get(letters(text)) || groupWords.get(plain(text));
      if (!known) continue;
      found.push(known);
      i += n - 1;
      break;
    }
  }
  const lands = found.filter((f) => f.length === 1 && !f[0].city).map((f) => f[0].country);
  const places = found.map((f) => {
    const inLand = f.find((p) => lands.includes(p.country));
    if (inLand) return inLand;
    // Vancouver is the one in Canada, but a name that two cities of like size share says nothing.
    return f.length > 1 && f[1].size * 2 > f[0].size ? null : f[0];
  }).filter(Boolean);
  // "PauseAI CZ Brno" is Brno, not the whole country.
  return places.filter((p, i) => places.findIndex((x) => x.country === p.country && x.state === p.state && x.city === p.city) === i)
    .filter((p) => p.city || !places.some((x) => x !== p && x.country === p.country && (x.city || (x.state && !p.state))))
    .map(({ size, ...p }) => p);
}

// The place of an online event is that of the group behind it. When the group's name has none, the title can name the chapter:
// "PauseAI Hungary: First Country Call", "Canada AI Safety: January Meetup". A place that a talk is about does not count.
const CHAPTER = [/^(?:PauseAI|ControlAI|AI Safety|EA|Effective Altruism) ([^:]+):/i, /^([^:]+?)(?: AI Safety)?:/i];
export function onlineFrom(e) {
  const group = groupPlaces(e.host);
  if (group.length) return group;
  for (const form of CHAPTER) {
    const name = form.exec(e.title)?.[1] || '';
    // The whole of it is the place, so "AI Safety in China: Free Course" is not one of China.
    if (name && (groupWords.has(plain(name)) || SHORT[name])) return groupPlaces(name);
  }
  return [];
}

const point = (c) => (c ? [c.lat, c.lon] : null);

// A country by any of its names, such as "Deutschland". Nothing when it is not known: then the biggest city of a name counts.
export function countryOf(name) {
  load();
  return countries.find((c) => c.name === name || (name && c.keys.includes(plain(name))))?.name || '';
}

function locate(city, country) {
  load();
  const extra = EXTRA[`${country}|${cityName(city)}`];
  if (extra) return extra;
  const [name, state] = String(city).split(',').map((s) => s.trim()); // "Edison, NJ"
  const known = byKey.get(plain(name)) || [];
  // With a state named, the city of that name in another state is the wrong one: Oakland, PA is not in California.
  const code = country === 'USA' && codeOf(state);
  if (code) return point(known.find((c) => c.country === country && c.state === code));
  return point(known.find((c) => c.country === country) || (country ? null : known[0]));
}
const codeOf = (state) => Object.keys(STATES).find((k) => k === String(state || '').toUpperCase() || plain(STATES[k]) === plain(state)) || (/^d\.?c\.?$/i.test(state || '') ? 'DC' : '');

// A small town by its name alone can be in several states, and the biggest of them need not be the one: "ControlAI New Hampshire" meets
// in Milford, New Hampshire, not in the larger one in Connecticut. So the state in the group's name decides.
export function cityOfGroup(city, country, host) {
  if (country !== 'USA' || !city || / and | & |[,/]/.test(city)) return city;
  load();
  if (EXTRA[`USA|${cityName(city)}`]) return city;
  const first = (byKey.get(plain(city)) || []).find((c) => c.country === 'USA');
  if (first?.size >= 100) return city;
  const codes = [...new Set(groupPlaces(host).filter((p) => p.country === 'USA' && p.state && !p.city).map((p) => codeOf(p.state)))];
  return codes.length === 1 && codes[0] !== first?.state ? `${city}, ${codes[0]}` : city;
}

// The points of an event: usually one, two for "Berkeley and London", none when the place is not known. A single place is only looked
// for in the event's own country, because a point in another one is worse than none.
export function pointsOf(e) {
  if (!e.city) return [];
  const country = countryOf(e.country);
  const whole = locate(e.city, country);
  if (whole) return [whole];
  const parts = String(e.city).split(/ and | & |\//).map((part) => part.replace(/\(.*?\)/g, '').trim()).filter(Boolean);
  return parts.map((part) => {
    const abroad = parts.length > 1 && partOf(part, country);
    return abroad && abroad.country !== country ? point(abroad) : locate(part, country);
  }).filter(Boolean);
}

// "Berkeley and London" is one event in two places: [{ city, country, state, at }] for each. [] for an event in one place, and where
// a part is not known.
export function eventPlaces(e) {
  if (!e.city || !/ and | & |\//.test(e.city)) return [];
  const country = countryOf(e.country);
  if (locate(e.city, country)) return [];
  const places = String(e.city).split(/ and | & |\//).map((part) => part.replace(/\(.*?\)/g, '').trim()).filter(Boolean).map((part) => {
    const c = partOf(part, country);
    const land = c && c.country !== country ? c.country : country;
    const at = land === country ? locate(part, country) : point(c);
    const city = cityIn(part, land);
    return at && { city, country: land, state: stateOf({ city, country: land }), at };
  });
  return places.length > 1 && places.every(Boolean) ? places : [];
}

// The biggest cities of a country, or of a state of the USA, apart from each other: of Los Angeles and Long Beach only the first.
const FAMILIAR = { UK: ['Manchester', 'Leeds', 'Cardiff', 'Belfast'] }; // well known, but behind a bigger neighbour or further down
const mainOf = new Map();
function mainCities(country, code) {
  const key = `${country}|${code}`;
  if (!mainOf.has(key)) {
    const main = [];
    for (const c of all.filter((x) => x.country === country && (!code || x.state === code) && x.size >= 100)) {
      if (main.length < (code ? 6 : 8) && !main.some((x) => distanceKm(point(x), point(c)) < 40)) main.push(c);
    }
    for (const name of FAMILIAR[country] || []) {
      const c = all.find((x) => x.country === country && x.name === name);
      if (c && !main.includes(c)) main.push(c);
    }
    mainOf.set(key, main);
  }
  return mainOf.get(key);
}

// The city of the location list that an event belongs to, so that Berkeley is under San Francisco and Kirkland under Seattle: the
// biggest city of 100,000 people within 20 km, or one within 40 km that is four times as big as the event's own, in another state only one of 500,000. New York and Newark
// are one (Michael, 29 December 2026), Amsterdam and Utrecht are two. Only for the list: the event keeps its own place.
const hubs = new Map();
function hubOf({ city, country }, at) {
  const key = `${country}|${city}|${at}`;
  if (!hubs.has(key)) {
    const near = all.filter((c) => c.country === country).map((c) => ({ c, km: distanceKm(at, point(c)) })).filter((x) => x.km <= 40);
    // "Bay Area" is not a city: its middle is closer to San Jose, but most of its events are in or near San Francisco.
    const name = plain(cityName(city) === 'Bay Area' ? 'San Francisco' : String(cityIn(city, country)).split(',')[0]);
    const own = near.find((x) => x.c.key === name || x.c.also.includes(name))?.c || near.reduce((a, b) => (!a || b.km < a.km ? b : a), null)?.c;
    const bigger = near.find((x) => x.c.size >= 100 && (x.km <= 20 || (x.c.size >= own.size * 4 && (x.c.state === own.state || x.c.size >= 500))))?.c; // the biggest first
    hubs.set(key, bigger && bigger.size > own.size ? bigger : own || null);
  }
  return hubs.get(key);
}

// What the location list offers for the countries and states that have events: { areas: [{ country, state, name }], cities:
// [{ country, state, city, name, lat, lon }] }. Every event with a known place is within 40 km of one of the cities. name is the one
// that the search gives. A town that no list knows stands there by itself, without a position. The regions are not lines of the list, but the search finds them.
export function offeredPlaces(events) {
  load();
  const spots = events.flatMap((e) => (e.places?.length ? e.places : [{ country: e.country, state: e.state, city: e.city, at: e.at?.[0] }])).filter((p) => p.country);
  const has = new Set(spots.map((p) => `${p.country}|${p.state || ''}`));
  const lands = new Set(spots.map((p) => p.country));
  const cities = [...new Map(spots.filter((p) => p.city).map((p) => {
    const c = (p.at && hubOf(p, p.at)) || { name: p.city, state: p.city.includes(',') ? '' : codeOf(p.state), country: p.country };
    return [cityLabel(c), c];
  })).values()];
  return {
    areas: AREAS.filter((a) => (a.state ? has.has(`${a.country}|${a.state}`) : lands.has(a.country))).map((a) => ({ country: a.country, state: a.state || '', name: a.name, ...(a.near ? { at: a.near.slice(0, 2) } : {}) })),
    cities: cities.map((c) => ({ country: c.country, state: (c.country === 'USA' && c.state !== 'DC' && STATES[c.state]) || '', city: c.name, name: cityLabel(c), lat: c.lat, lon: c.lon })),
  };
}

const cityLabel = (c) => [c.name.replace(/, DC$/, ''), c.name.endsWith(', DC') ? 'DC' : c.state, c.country].filter(Boolean).join(', ');

// Cities that start with what was typed, the biggest first. "cambridge, ma" and "cambridge uk" narrow it down.
export function suggest(typed, limit = 7) {
  load();
  const q = plain(typed);
  if (q.length < 2) return [];
  const out = [];
  // A short name such as SF or LA means that city, whatever else starts with those letters. Where another city has that very
  // name, as Syracuse in New York has that of Siracusa, the bigger one is first.
  const exact = all.some((x) => x.also.includes(q)) ? all.filter((x) => x.key === q || x.also.includes(q)) : [];
  for (const c of [...exact, ...offered]) {
    if (!c.key.startsWith(q) && !c.also.some((k) => k.startsWith(q)) && !(q.startsWith(c.key + ' ') && plain(cityLabel(c)).startsWith(q))) continue;
    const name = cityLabel(c);
    if (!out.some((x) => x.name === name)) out.push({ name, lat: c.lat, lon: c.lon });
    if (out.length === limit) break;
  }
  return out;
}

// Countries by what was typed: first those that start with it, then those with a later word that does, as in "South Korea".
export function suggestCountries(typed, limit = 5) {
  load();
  const q = plain(typed);
  if (q.length < 2) return [];
  const starts = countries.filter((c) => c.keys.some((k) => k.startsWith(q)));
  const inside = q.length < 3 ? [] : countries.filter((c) => !starts.includes(c) && c.keys.some((k) => k.includes(' ' + q)));
  return [...starts, ...inside].slice(0, limit).map((c) => c.name);
}

// States of the USA that start with what was typed.
export function suggestStates(typed, limit = 4) {
  const q = plain(typed).replace(/ (usa|state)$/, '');
  return q.length < 3 ? [] : Object.values(STATES).filter((s) => plain(s).startsWith(q)).sort().slice(0, limit);
}

// Regions by what was typed: "socal", "bay area", "new eng".
export function suggestAreas(typed) {
  const q = plain(typed).replace(/ usa$/, '');
  return q.length < 3 ? [] : AREAS.filter((a) => [a.name, ...a.also].some((n) => plain(n).startsWith(q))).map((a) => a.name);
}

// The answer of the search box. A region is not listed a second time as a city.
export function searchPlaces(q) {
  const areas = suggestAreas(q);
  return { countries: suggestCountries(q), areas, states: suggestStates(q), cities: suggest(q).filter((c) => !areas.some((a) => c.name.startsWith(`${a}, `))) };
}

// The city to name for a rough position, such as { name: 'Toronto, Ontario, Canada', lat, lon }: the biggest within 30 km that is
// in the country of the nearest one, so that Windsor is not Detroit. Null where no city is within 300 km.
export function cityNear(at) {
  load();
  const by = all.map((c) => ({ c, km: distanceKm(at, [c.lat, c.lon]) })); // the biggest first
  const nearest = by.reduce((a, b) => (b.km < a.km ? b : a));
  if (nearest.km > 300) return null;
  const { c } = by.find((x) => x.km <= 30 && x.c.country === nearest.c.country) || nearest;
  return { name: cityLabel(c), lat: c.lat, lon: c.lon };
}

export function distanceKm([aLat, aLon], [bLat, bLon]) {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLon - aLon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// "n:52.52,13.40,80|Berlin, Germany" is everything within 80 km of there. A distance of 0 is any distance: every event in person.
// Returns null for any other place.
export function nearPlace(place) {
  const m = String(place || '').match(/^n:(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?),(\d{1,5})\|([^;]{1,80})$/);
  return m ? { at: [Number(m[1]), Number(m[2])], km: Number(m[3]), name: m[4] } : null;
}
const cityKey = (name) => String(name || '').split(',')[0].trim().toLowerCase();
// An event without a point still counts when it is in the named city, so a town the city list does not know is not dropped.
export function isNear(e, near) {
  if (!near) return false;
  if (!near.km) return !!(e.city || e.country || (e.at || []).length);
  if ((e.at || []).some((p) => distanceKm(p, near.at) <= near.km)) return true;
  if ((e.at || []).length) return false;
  const here = cityKey(near.name);
  return [e.city, ...(e.places || []).map((p) => p.city)].some((c) => cityKey(c) === here);
}

// radius= in a link is miles, or "any". It rewrites every near place and leaves a country or a state as it is.
export function radiusKm(value) {
  const s = String(value || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'any' || s === '0') return 0;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n <= 2000 ? Math.round(n * 1.609) : null;
}
export function withRadius(place, radius) {
  const km = radiusKm(radius);
  if (km == null) return place;
  return placesIn(place).map((p) => {
    const near = nearPlace(p);
    return near ? `n:${near.at[0]},${near.at[1]},${km}|${near.name}` : p;
  }).join(';');
}
export function radiusOf(place) {
  const near = placesIn(place).map(nearPlace).find(Boolean);
  return !near ? '' : near.km ? String(Math.max(1, Math.round(near.km / 1.609))) : 'any';
}

// People drive further for a protest than for a reading group. With a city or the area around one chosen, protests and actions in
// person within 150 km of it count too, such as one in Sacramento for the Bay Area (Michael, 29 December 2026). Not for a country, a
// state or half of one, and not when someone has drawn a circle of less than 40 km. isDrive in lib/home.html is the same rule.
const DRIVE = 150;
export const isDrive = (e, place) => ['Protest', 'Action'].includes(e.type) && placesIn(place).some((p) => {
  const near = nearPlace(p);
  const [country, name] = p.slice(2).split('|');
  const at = near ? near.km >= 40 && near.at
    : p.startsWith('p:') ? locate(name, country)
      : p.startsWith('r:') && AREAS.find((a) => a.name === name)?.near;
  return !!at && (e.at || []).some((x) => distanceKm(x, at) <= DRIVE);
});

// Online events of "this region" are those of the chosen country and of its neighbors with a similar political system (Michael,
// 29 December 2026). Europe is the EU with Iceland, Norway, Switzerland and the UK. Any other country is alone.
// lib/home.html has the same list.
export const ALIKE = [
  ['USA', 'Canada'],
  ['Australia', 'New Zealand'],
  ['Austria', 'Belgium', 'Bulgaria', 'Croatia', 'Cyprus', 'Czech Republic', 'Denmark', 'Estonia', 'Finland', 'France', 'Germany', 'Greece', 'Hungary', 'Iceland', 'Ireland', 'Italy', 'Latvia', 'Lithuania', 'Luxembourg', 'Malta', 'Netherlands', 'Norway', 'Poland', 'Portugal', 'Romania', 'Slovakia', 'Slovenia', 'Spain', 'Sweden', 'Switzerland', 'UK'],
];
const alike = (country) => ALIKE.find((g) => g.includes(country)) || [country];

// The country, and in the USA the state, of a chosen place. A country alone has no state.
function scopeOf(place) {
  const near = nearPlace(place);
  if (near) {
    const bits = near.name.split(', ');
    const country = countryName(bits.at(-1));
    const city = bits[0];
    return { country, city, state: usState(city, country, bits[1]) };
  }
  const kind = place.charAt(0);
  const [country, rest] = place.slice(2).split('|');
  if (kind === 'c') return { country };
  if (kind === 's') return { country, state: rest };
  if (kind === 'r') return { country, state: AREAS.find((a) => a.country === country && a.name === rest)?.state || '', area: rest };
  if (kind === 'p') return { country, city: rest, state: usState(rest, country) };
  return { country: '' };
}
function usState(city, country, code) {
  if (country !== 'USA') return '';
  if (cityName(city) === 'Washington, DC') return 'District of Columbia';
  return (code && (STATES[code.toUpperCase()] || Object.values(STATES).find((s) => plain(s) === plain(code)))) || stateOf({ city, country }) || '';
}
function groupState(f) {
  if (f.state) return f.state;
  return f.city ? usState(f.city, f.country) : '';
}

// Whether a group behind an online event (from, as onlineFrom gives it) is in the region of a chosen place. isLocal in lib/home.html
// is the same rule for the page. A group of a whole country stays in that country and its alike neighbors. A group of one state or
// city stays in that state, or in that city where the country has no states (Michael, 29 December 2026).
export const isFrom = (from, place) => placesIn(place).some((p) => {
  const scope = scopeOf(p);
  return (from || []).some((f) => {
    const theirs = groupState(f);
    if (!theirs && !f.city) return alike(scope.country).includes(f.country);
    if (f.country !== scope.country) return false;
    if (!scope.state && !scope.city && !scope.area) return true;
    if (scope.state) return Boolean(theirs) && theirs === scope.state;
    return true;
  });
});

// The city and country that an address names: "Betahaus, Rudi-Dutschke-Str. 23, 10969 Berlin, Germany". Its last parts are read first.
// Only whole parts count, so a street called after a city is not one. Gives null when no known city stands in it, or when
// two could be meant: a wrong place is worse than none.
const PROVINCES = /^(AB|BC|MB|NB|NL|NS|ON|PE|QC|SK|NSW|QLD|VIC|TAS|ACT|Alberta|British Columbia|Manitoba|Ontario|Québec|Quebec|Nova Scotia|New South Wales|Queensland|Tasmania)$/i;
const LAND_OF = { AB: 'Canada', BC: 'Canada', MB: 'Canada', NS: 'Canada', ON: 'Canada', QC: 'Canada', SK: 'Canada', NSW: 'Australia', QLD: 'Australia', VIC: 'Australia', ACT: 'Australia', TAS: 'Australia' };
const POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b|\b[A-Z]\d[A-Z] ?\d[A-Z]\d\b|\b(?:[A-Z]{1,2}-)?\d{3,6}(?:[- ]\d{2,4})?(?: [A-Z]{2}\b(?=\s+\p{L}))?/gu;
export function placeIn(address) {
  load();
  let country = '';
  let state = '';
  let territory = false;
  const parts = [];
  // "London, UK; Bay Area, USA" is two places, and code does not choose.
  address = String(address || '').replace(/\bD\.\s?C\b\.?|\bDistrict of Columbia\b/gi, 'DC').replace(/\bDC,\s*DC\b/g, 'DC');
  const several = String(address || '').split(/;| \/ /).map((s) => s.trim()).filter(Boolean);
  if (several.length > 1) {
    const each = several.map((s) => placeIn(s));
    if (each.includes(null) || new Set(each.map((x) => `${x.city}|${x.country}`)).size > 1) return null;
    return each[0];
  }
  for (const raw of String(address || '').split(/[,;\n|()]+| [–-] /).reverse()) {
    let part = raw.replace(POSTCODE, ' ').replace(/\s+/g, ' ').trim();
    if (!part) continue;
    // "Montréal, QC Canada" and "Sacramento, CA United States" have two parts in one.
    const ends = !country && countries.flatMap((c) => c.keys.map((k) => [c.name, k])).find(([, k]) => plain(part) === k || (plain(part).endsWith(` ${k}`) && k.length > 3));
    // Singapore is a city as well, and Georgia a state.
    if (ends && !(ends[0] === 'Georgia' && state)) {
      country = ends[0];
      const words = part.split(' ');
      part = words.slice(0, words.length - ends[1].split(' ').length).join(' ');
      if (!part && country === 'Singapore') part = 'Singapore';
      if (!part) continue;
    }
    if (!state && (!country || country === 'USA')) {
      const code = part.match(/(?:^| )([A-Z]{2})$/)?.[1];
      const name = Object.entries(STATES).find(([, s]) => plain(s) === plain(part));
      if (STATES[code] || (name && !parts.length && !/^(New York|Washington)$/i.test(part) && (country === 'USA' || name[1] !== 'Georgia'))) {
        state = STATES[code] ? code : name[0];
        country = 'USA';
        part = STATES[code] ? part.slice(0, -2).trim() : '';
        if (!part) continue;
      }
    }
    const province = part.match(/(?:^| )([A-Z]{2,3})$/)?.[1];
    if (LAND_OF[province] && (!country || country === LAND_OF[province])) {
      country = LAND_OF[province];
      territory = province === 'ACT';
      part = part.slice(0, -province.length).trim();
    }
    if (part && !PROVINCES.test(part)) parts.push(part);
  }
  if (territory) return found(byKey.get('canberra').find((c) => c.country === 'Australia')); // its suburbs share names with towns elsewhere
  if (country === 'USA' && state === 'DC') return found(byKey.get('washington')?.find((c) => c.state === 'DC') || byKey.get(plain('Washington, DC'))?.[0]);
  const cities = (name) => (byKey.get(plain(name)) || byKey.get(plain(cityName(name))) || []).filter((c) => (!country || c.country === country) && (!state || c.state === state));
  for (const whole of parts) {
    // Feeds run the lines of an address together: "The Seattle Public Library Seattle, WA". With the country known, the last words count.
    const words = whole.split(' ');
    const names = country ? words.map((_, i) => words.slice(i).join(' ')).slice(-4) : [];
    let [name, known] = [whole, ...names].map((n) => [n, cities(n)]).find(([, x]) => x.length) || [];
    if (!known) continue;
    // "Royal Tunbridge Wells, Tunbridge Wells TN1": the last word alone is another town.
    const longer = name !== whole && parts.find((p) => plain(p).endsWith(` ${plain(name)}`) && cities(p).length);
    if (longer) known = cities(longer);
    if (country) return found(country === 'Australia' ? cityOf(known[0]) : known[0]);
    // Without a country only a big city that has its name nearly to itself.
    if (known[0].size >= 200 && (!known[1] || known[0].size >= 5 * known[1].size)) return found(known[0]);
    return null;
  }
  const area = country === 'USA' || !country ? parts.find((p) => [BAY_AREA.key, ...BAY_AREA.also].includes(plain(p))) : '';
  return area ? found(BAY_AREA) : null;
}
// Addresses in Australia name the suburb, and people look for the city.
const cityOf = (c) => (c.size >= 300 ? c : all.find((x) => x.country === c.country && x.size >= 300 && distanceKm([x.lat, x.lon], [c.lat, c.lon]) <= 40) || c);
const found = (c) => (c ? { city: cityIn(c.name, c.country), country: c.country, state: c.state, at: [c.lat, c.lon] } : null);

// Whether a part of an address is only a country, state, region or city, or a postcode. country: where the event is.
export function isRegion(part, country = '') {
  load();
  const name = String(part || '').replace(POSTCODE, ' ').replace(/\s+/g, ' ').trim();
  if (!name || STATES[name] || PROVINCES.test(name) || [BAY_AREA.key, ...BAY_AREA.also].includes(plain(name))) return true;
  if (countries.some((c) => c.keys.includes(plain(name))) || Object.values(STATES).some((s) => plain(s) === plain(name)) || countryName(name) !== name) return true;
  if (placeIn(name)) return true;
  return (byKey.get(plain(cityName(name))) || []).some((c) => c.country === countryName(country));
}

// The place someone gives with a posted event, as { city, country } the way the site writes it, or null where the search does not know
// it: then the event would be on no line of the location list, or on the wrong one. The state stays when the name alone is another city.
export function postedPlace(city, country) {
  const land = countryOf(country);
  if (!land || / and | & |\//.test(city)) return null;
  const at = locate(city, land);
  if (!at) return null;
  const known = all.find((c) => c.country === land && c.lat === at[0] && c.lon === at[1]);
  const alone = known && String(locate(known.name, land)) === String(at);
  return { city: alone ? cityIn(known.name, land) : known?.state ? `${known.name}, ${known.state}` : cityIn(city, land), country: land };
}

// Events in person that no city of the list has, for the list that Claude reads: the town is misspelled, too small, or not a town.
export const unplaced = (events) => events.filter((e) => e.city && e.country && !pointsOf(e).length);

// The same for a city and country as they stand on the site.
export function placeOf(city, country) {
  load();
  if (!city) return null;
  const at = pointsOf({ city, country });
  if (at.length !== 1) return null;
  const [name, code] = String(city).split(',').map((s) => s.trim());
  const c = (byKey.get(plain(cityName(city))) || byKey.get(plain(name)) || []).find((x) => x.lat === at[0][0] && x.lon === at[0][1]);
  return { city, country: countryName(country), state: c?.state || (STATES[code] ? code : EXTRA_STATE[cityName(city)] || ''), at: at[0] };
}

const US_ZONE = { AK: 'Anchorage', AZ: 'Phoenix', HI: 'Honolulu' };
for (const s of ['CA', 'NV', 'OR', 'WA']) US_ZONE[s] = 'Los_Angeles';
for (const s of ['CO', 'MT', 'NM', 'UT', 'WY', 'ID']) US_ZONE[s] = 'Denver';
for (const s of ['AL', 'AR', 'IA', 'IL', 'KS', 'LA', 'MN', 'MO', 'MS', 'ND', 'NE', 'OK', 'SD', 'TN', 'TX', 'WI']) US_ZONE[s] = 'Chicago';
// Where a state has two zones: the longitude at which the other one begins, and on which side of it.
const US_SPLIT = { TN: ['>', -85.6, 'New_York'], KY: ['<', -86.1, 'Chicago'], IN: ['<', -87, 'Chicago'], FL: ['<', -85.2, 'Chicago'], TX: ['<', -105, 'Denver'], ND: ['<', -101.5, 'Denver'], SD: ['<', -101.2, 'Denver'], NE: ['<', -101.5, 'Denver'] };

// Names of zones that are out of use, and that people would see behind a time.
const NEW_NAME = { 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon' };

// The time zone at a place, or '' where the list of countries does not settle it.
export function zoneAt({ country, state, at: [lat, lon] }) {
  if (country === 'USA') {
    if (!state) return '';
    if (state === 'ID' && lat > 45.5) return 'America/Los_Angeles';
    const [side, line, other] = US_SPLIT[state] || [];
    return 'America/' + (side && (side === '>' ? lon > line : lon < line) ? other : US_ZONE[state] || 'New_York');
  }
  const from = (steps) => steps.find(([west]) => lon >= west)?.[1] || '';
  if (country === 'Canada') return from([[-59.5, 'America/St_Johns'], [-68, 'America/Halifax'], [-89, 'America/Toronto'], [-101.4, 'America/Winnipeg'], [-110, 'America/Regina'], [-116, 'America/Edmonton'], [-140, 'America/Vancouver']]);
  if (country === 'Australia') {
    if (lon > 141) return lat < -39.5 ? 'Australia/Hobart' : lat > -28.2 ? 'Australia/Brisbane' : lon < 147.2 && lat < -34 ? 'Australia/Melbourne' : 'Australia/Sydney';
    return lon < 129 ? 'Australia/Perth' : lat > -26 ? 'Australia/Darwin' : 'Australia/Adelaide';
  }
  // The part of a country in which one zone holds: the west and the east end of it.
  const main = { Spain: [-10, 5, 'Europe/Madrid'], Portugal: [-10, -6, 'Europe/Lisbon'], 'New Zealand': [160, 180, 'Pacific/Auckland'], China: [98, 135, 'Asia/Shanghai'], Brazil: [-50, -34, 'America/Sao_Paulo'],
    Mexico: [-103, -88, 'America/Mexico_City'], Indonesia: [95, 114, 'Asia/Jakarta'], Ukraine: [22, 41, 'Europe/Kyiv'], Germany: [5, 16, 'Europe/Berlin'], Malaysia: [99, 120, 'Asia/Kuala_Lumpur'], Chile: [-76, -66, 'America/Santiago'] }[country];
  if (main) return lon >= main[0] && lon <= main[1] ? main[2] : '';
  const code = Object.keys(CITIES).find((c) => nameOf(c) === country);
  const zones = code ? new Intl.Locale(`und-${code}`).timeZones || new Intl.Locale(`und-${code}`).getTimeZones?.() || [] : [];
  return zones.length === 1 ? NEW_NAME[zones[0]] || zones[0] : '';
}
