import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areasOf, cityNear, cityOfGroup, distanceKm, eventPlaces, groupAreas, groupPlaces, isDrive, isFrom, isNear, nearPlace, offeredPlaces, onlineFrom, pointsOf, radiusOf, searchPlaces, stateOf, suggest, suggestCountries, suggestStates, withRadius } from '../lib/geo.js';
import { buildCalendar, calendarName, eventPasses, parseFilters, publishedEvents } from '../lib/calendar.js';

const spot = (city, country) => pointsOf({ city, country })[0];

test('the cities in the listings are found, in the right country', () => {
  const places = [['Amsterdam', 'Netherlands'], ['Annapolis', 'USA'], ['Bay Area', 'USA'], ['Bengaluru', 'India'], ['Brøndby', 'Denmark'], ['Canberra', 'Australia'],
    ['Davos', 'Switzerland'], ['Edison, NJ', 'USA'], ['Freiburg', 'Germany'], ['Geneva', 'Switzerland'], ['Göteborg', 'Sweden'], ['Hostačov', 'Czech Republic'], ['Humlebæk', 'Denmark'],
    ['Kirkland', 'USA'], ['Lagos', 'Portugal'], ['Montreal', 'Canada'], ['New York', 'USA'], ['Reykjavik', 'Iceland'], ['Royal Tunbridge Wells', 'UK'],
    ['Sacramento', 'USA'], ['Vila Nova de Gaia', 'Portugal'], ['Wadern', 'Germany'], ['Washington, DC', 'USA']];
  for (const [city, country] of places) assert.ok(spot(city, country), `${city}, ${country}`);
  assert.ok(distanceKm(spot('Cambridge', 'UK'), spot('London', 'UK')) < 90);
  assert.ok(distanceKm(spot('Cambridge', 'USA'), spot('Boston', 'USA')) < 10);
  assert.ok(distanceKm(spot('Lagos', 'Portugal'), spot('Lisbon', 'Portugal')) < 250);
});

// English and other common names, by the name lib/cities.js has: "typed|country|listed near".
const NAMES = `Geneva|Switzerland|46.2,6.1;Lucerne|Switzerland|47,8.3;St. Gallen|Switzerland|47.4,9.4;Biel|Switzerland|47.1,7.2;Seville|Spain|37.4,-6;Majorca|Spain|39.6,2.7
San Sebastian|Spain|43.3,-2;Vitoria|Spain|42.9,-2.7;Padua|Italy|45.4,11.9;Syracuse|Italy|37.1,15.3;Florence|Italy|43.8,11.3;Bruges|Belgium|51.2,3.2;Antwerp|Belgium|51.2,4.4
Quebec City|Canada|46.8,-71.2;Québec|Canada|46.8,-71.2;Cologne|Germany|50.9,7;Nuremberg|Germany|49.5,11.1;Hanover|Germany|52.4,9.7;Frankfurt|Germany|50.1,8.7;Muenster|Germany|52,7.6
Düsseldorf|Germany|51.2,6.8;Duesseldorf|Germany|51.2,6.8;Gothenburg|Sweden|57.7,12;Aarhus|Denmark|56.2,10.2;Elsinore|Denmark|56,12.6;Den Bosch|Netherlands|51.7,5.3
St Petersburg|Russia|59.9,30.3;Galway|Ireland|53.3,-9;Limerick|Ireland|52.7,-8.6;Heraklion|Greece|35.3,25.1;Dunkirk|France|51,2.4;Marseilles|France|43.3,5.4;Newcastle|UK|55,-1.6
Hull|UK|53.7,-0.3;St Andrews|UK|56.3,-2.8;Panama City|Panama|9,-79.5;Marrakech|Morocco|31.6,-8;Gurugram|India|28.5,77;Kochi|India|9.9,76.3;Trivandrum|India|8.5,77;Xian|China|34.3,108.9
Astana|Kazakhstan|51.2,71.4;CDMX|Mexico|19.4,-99.1;HCMC|Vietnam|10.8,106.6;Saint Louis|USA|38.6,-90.2;St. Paul|USA|44.9,-93.1;Bronx|USA|40.8,-73.9`
  .split(/[;\n]/).map((s) => s.split('|')).map(([city, country, at]) => ({ city, country, at: at.split(',').map(Number) }));

test('a city is found under its English name, in the search and for an event', () => {
  for (const { city, country, at } of NAMES) {
    assert.ok(suggest(city).some((c) => c.name.endsWith(country) && distanceKm([c.lat, c.lon], at) < 25), `the search for ${city}: ${suggest(city).map((c) => c.name)}`);
    assert.ok(spot(city, country) && distanceKm(spot(city, country), at) < 25, `${city}, ${country}: ${spot(city, country)}`);
  }
  assert.equal(suggest('geneva')[0].name, 'Geneva, Switzerland');
  assert.equal(suggest('syracuse')[0].name, 'Syracuse, NY, USA', 'the bigger city of that name is first');
});

test('an event never has a point in another country than its own', () => {
  assert.deepEqual(pointsOf({ city: 'Bruges', country: 'Italy' }), []);
  assert.deepEqual(pointsOf({ city: 'Oxford (Exam Schools)', country: 'France' }), []);
  assert.ok(distanceKm(spot('Somerset', 'UK'), spot('Bristol', 'UK')) < 60, 'the county, not the town in New Jersey');
  assert.ok(distanceKm(spot('Berlin', 'Deutschland'), spot('Berlin', 'Germany')) < 1, 'a country under its own name is that country');
});

test('the Bay Area can be searched for', () => {
  const [bay] = suggest('bay area');
  assert.equal(bay.name, 'Bay Area, CA, USA');
  for (const city of ['San Francisco', 'Berkeley', 'Oakland', 'Stanford', 'San Jose']) assert.ok(distanceKm([bay.lat, bay.lon], spot(city, 'USA')) < 80, city);
  assert.equal(suggest('sf')[0].name, 'San Francisco, CA, USA');
});

test('an event in two cities has both points, and an unknown place has none', () => {
  assert.equal(pointsOf({ city: 'Tübingen and Berlin', country: 'Germany' }).length, 2);
  assert.equal(pointsOf({ city: 'Berkeley and London', country: 'USA' }).length, 2);
  assert.ok(distanceKm(pointsOf({ city: 'Berkeley and London', country: 'USA' })[1], spot('London', 'UK')) < 1, 'the London in the UK, not the one in Ohio');
  assert.equal(pointsOf({ city: 'Cambridge (UK) and Washington D.C.', country: 'UK' }).length, 2);
  assert.deepEqual(pointsOf({ city: '11 Asia-Pacific cities', country: '' }), []);
  assert.deepEqual(pointsOf({ city: '', country: 'Germany' }), []);
});

test('typing finds the biggest city first, and a state or country narrows it down', () => {
  assert.equal(suggest('berl')[0].name, 'Berlin, Germany');
  assert.equal(suggest('san fr')[0].name, 'San Francisco, CA, USA');
  assert.equal(suggest('cambridge, ma')[0].name, 'Cambridge, MA, USA');
  assert.equal(suggest('washington')[0].name, 'Washington, DC, USA');
  assert.equal(suggest('sao paulo')[0].name, 'São Paulo, Brazil');
  assert.equal(suggest('göteborg')[0].name, 'Göteborg, Sweden');
  for (const [typed, name] of [['cologne', 'Cologne, Germany'], ['köln', 'Cologne, Germany'], ['gothenburg', 'Göteborg, Sweden'], ['bangalore', 'Bengaluru, India'], ['nyc', 'New York, NY, USA'],
    ['new york city', 'New York, NY, USA'], ['dc', 'Washington, DC, USA'], ['sf', 'San Francisco, CA, USA'], ['la', 'Los Angeles, CA, USA'], ['aarhus', 'Århus, Denmark']]) {
    assert.equal(suggest(typed)[0]?.name, name, typed);
  }
  assert.deepEqual(suggest('x'), []);
  assert.deepEqual(suggest('zzzzzz'), []);
});

test('countries are found by any name people use for them', () => {
  for (const [typed, name] of [['germ', 'Germany'], ['Deutschland', 'Germany'], ['us', 'USA'], ['united states', 'USA'], ['england', 'UK'],
    ['holland', 'Netherlands'], ['czechia', 'Czech Republic'], ['turkey', 'Türkiye'], ['korea', 'South Korea'], ['uae', 'United Arab Emirates'], ['cote d', 'Côte d’Ivoire']]) {
    assert.ok(suggestCountries(typed).includes(name), `${typed}: ${suggestCountries(typed)}`);
  }
  assert.equal(suggestCountries('france')[0], 'France');
  assert.deepEqual(suggestCountries('x'), []);
  assert.deepEqual(suggestCountries('berlin'), []);
});

test('a distance filter works on the page and in the calendar feed', () => {
  const at = (city, country, more) => ({ id: city, title: city, start: '2027-01-12', end: '2027-01-12', time: '', city, country, online: false, at: pointsOf({ city, country }), ...more });
  const events = [at('Oakland', 'USA'), at('Sacramento', 'USA'), at('Seattle', 'USA'), at('', '', { id: 'call', title: 'call', online: true })];
  const place = 'n:37.77,-122.42,80|San Francisco, CA, USA';
  const names = (filters) => events.filter((e) => eventPasses(e, filters)).map((e) => e.id);
  assert.deepEqual(names(parseFilters({ place, online: '0' }, events)), ['Oakland']);
  assert.deepEqual(names(parseFilters({ place }, events)), ['Oakland', 'call']);
  assert.deepEqual(names(parseFilters({ place: place.replace(',80|', ',200|'), online: '0' }, events)), ['Oakland', 'Sacramento']);
  assert.equal(calendarName(parseFilters({ place }, events)), 'AI Safety Events — Near San Francisco, CA, USA');
  assert.match(buildCalendar(events, parseFilters({ place }, events)), /SUMMARY:Oakland/);
  assert.equal(nearPlace('n:abc|x'), null);
  assert.equal(isNear({ at: [] }, nearPlace(place)), false);
});

test('a radius in the address limits in-person events, and any distance does not', () => {
  const at = (city, country, more) => ({ id: city, title: city, start: '2027-01-12', end: '2027-01-12', time: '', city, country, state: stateOf({ city, country }), online: false, at: pointsOf({ city, country }), ...more });
  const events = [at('Oakland', 'USA'), at('Sacramento', 'USA'), at('Seattle', 'USA'), { id: 'town', title: 'town', start: '2027-01-12', end: '2027-01-12', time: '', city: 'San Francisco', country: 'USA', state: 'California', online: false, at: [] }, at('', '', { id: 'call', title: 'call', online: true })];
  const place = 'n:37.77,-122.42,80|San Francisco, CA, USA';
  const names = (query) => events.filter((e) => eventPasses(e, parseFilters(query, events))).map((e) => e.id);
  assert.equal(withRadius(place, '25'), 'n:37.77,-122.42,40|San Francisco, CA, USA');
  assert.equal(withRadius('s:USA|California', '50'), 's:USA|California');
  assert.equal(radiusOf(place), '50');
  assert.deepEqual(names({ place, radius: '25', online: '0' }), ['Oakland', 'town']);
  assert.deepEqual(names({ place, radius: '100', online: '0' }), ['Oakland', 'Sacramento', 'town']);
  assert.deepEqual(names({ place, radius: 'any', online: '0' }), ['Oakland', 'Sacramento', 'Seattle', 'town']);
  assert.deepEqual(names({ place: 's:USA|California', radius: '25', online: '0' }), ['Oakland', 'Sacramento', 'town']);
  assert.equal(parseFilters({ place, radius: 'any' }, events).place, 'n:37.77,-122.42,0|San Francisco, CA, USA');
});

test('an event in the USA has its state', () => {
  for (const [city, state] of [['Berkeley', 'California'], ['Bay Area', 'California'], ['New York', 'New York'], ['Kirkland', 'Washington'], ['Edison, NJ', 'New Jersey'],
    ['Wilmington, DE', 'Delaware'], ['Berkeley and London', 'California'], ['London and Berkeley', 'California'], ['Portland, Maine', 'Maine'], ['California', 'California'],
    ['Washington, DC', ''], ['Washington D.C.', ''], ['Nowhere Springs', ''], ['', '']]) assert.equal(stateOf({ city, country: 'USA' }), state, city);
  assert.equal(stateOf({ city: 'Cambridge', country: 'UK' }), '');
  assert.deepEqual(suggestStates('calif'), ['California']);
  assert.deepEqual(suggestStates('new york'), ['New York']);
  assert.deepEqual(suggestStates('ca'), []);
});

test('a group is where its name says, and nowhere when that is not clear', () => {
  const at = (name) => groupPlaces(name).map((p) => [p.country, p.state, p.city].filter(Boolean).join('|')).join(' + ');
  for (const [name, want] of [['PauseAI Sverige', 'Sweden'], ['PauseAI UK', 'UK'], ['PauseAI CZ student group', 'Czech Republic'], ['PauseAI CZ Brno', 'Czech Republic|Brno'],
    ['ControlAI Wisconsin', 'USA|Wisconsin'], ['DC AI Safety Collective', 'USA|Washington, DC'], ['ControlAI NYC', 'USA|New York|New York'], ['PauseAI München', 'Germany|Munich'],
    ['Hong Kong AI Safety Hub', 'Hong Kong'], ['Vancouver AI Safety Hub (VASH)', 'Canada|Vancouver'], ['AI Safety Australia & New Zealand', 'Australia + New Zealand'],
    ['PauseAI St. Louis', 'USA|Missouri|St. Louis'], ['Safe AI Germany Frankfurt', 'Germany|Frankfurt am Main'], ['PauseAI New Brunswick', ''],
    ['AI Safety Poland (hosted by Jakub Krys and AI Safety Poland)', 'Poland'],
    // Words, surnames and names that several places share.
    ['Lens Academy', ''], ['Arcadia Impact', ''], ['AI Safety Reading Group', ''], ['Georgia State University', ''], ['Ben Jordan', ''], ['join us', ''], ['PauseAI en Español', ''],
    ['BlueDot Impact', ''], ['', '']]) assert.equal(at(name), want, name);
});

test('an online group of one state is not in another state', () => {
  const from = onlineFrom({ host: 'ControlAI Wisconsin', title: 'Informal Member Meeting' });
  assert.deepEqual(from.map((p) => p.state), ['Wisconsin']);
  for (const place of ['s:USA|Wisconsin', 'p:USA|Milwaukee', 'c:USA', 'n:43.07,-89.40,40|Madison, WI, USA']) assert.ok(isFrom(from, place), place);
  for (const place of ['s:USA|California', 'p:USA|San Francisco', 'r:USA|Bay Area', 'p:Canada|Toronto', 'c:Germany']) assert.ok(!isFrom(from, place), place);
  const caps = onlineFrom({ host: 'California Advocacy for Pacing and Safeguards (CAPS)', title: 'Call' });
  assert.ok(isFrom(caps, 's:USA|California') && isFrom(caps, 'p:USA|San Francisco') && !isFrom(caps, 's:USA|Wisconsin'));
  const uk = onlineFrom({ host: 'PauseAI UK', title: 'All Hands' });
  assert.ok(isFrom(uk, 'c:UK') && !isFrom(uk, 'c:France') && !isFrom(uk, 'p:UK|London'));
  const muc = onlineFrom({ host: 'PauseAI München', title: 'Call' });
  assert.ok(isFrom(muc, 'p:Germany|Munich') && isFrom(muc, 'c:Germany') && !isFrom(muc, 'p:Germany|Berlin'));
  assert.ok(!isFrom([], 'c:USA'), 'a group with no place is worldwide');
});

test('an online event is from the place of its group, or of the chapter in its title', () => {
  const from = (host, title) => onlineFrom({ host, title }).map((p) => p.city || p.state || p.country).join();
  assert.equal(from('PauseAI UK', 'All Hands'), 'UK');
  assert.equal(from('PauseAI', 'PauseAI Hungary: First Country Call'), 'Hungary');
  assert.equal(from('BlueDot Impact', 'Canada AI Safety: January Meetup'), 'Canada');
  assert.equal(from('BlueDot Impact', 'AI Safety in China: Free Course'), '', 'a topic is not a place');
  assert.equal(from('Institute for the AI Century', 'US-China Collaboration on AI Safety: A Lab-First Path'), '');
  assert.equal(from('Firebell', 'Weekly call'), '');
});

test('a state works as a place in the calendar feed', () => {
  const at = (city, country, more) => ({ id: city, city, country, state: stateOf({ city, country }), online: false, ...more });
  const events = [at('Oakland', 'USA'), at('Seattle', 'USA'), at('Berlin', 'Germany'), at('', '', { id: 'call', online: true })];
  const names = (query) => events.filter((e) => eventPasses(e, parseFilters(query, events))).map((e) => e.id);
  assert.deepEqual(names({ place: 's:USA|California', online: '0' }), ['Oakland']);
  assert.deepEqual(names({ place: 's:United States|Washington' }), ['Seattle', 'call']);
  assert.equal(calendarName(parseFilters({ place: 's:USA|California' })), 'AI Safety Events — California');
  assert.equal(calendarName(parseFilters({ place: 's:USA|New York' })), 'AI Safety Events — New York State');
  assert.equal(calendarName(parseFilters({ place: 'p:USA|New York' })), 'AI Safety Events — New York');
});

test('regions: Northern and Southern California, the Bay Area and those across states', () => {
  const at = (city) => areasOf({ city, country: 'USA' }).join(', ');
  for (const [city, areas] of [['Berkeley', 'Bay Area, Northern California'], ['Bay Area', 'Bay Area, Northern California'], ['Sacramento', 'Northern California'],
    ['Fresno', 'Northern California'], ['Los Angeles', 'Southern California'], ['Bakersfield', 'Southern California'], ['San Diego', 'Southern California'],
    ['Ithaca', 'Upstate New York'], ['New York', ''], ['Washington, DC', 'DC area'], ['Boston', 'New England'], ['Seattle', 'Pacific Northwest'], ['Houston', '']]) assert.equal(at(city), areas, city);
  assert.deepEqual(areasOf({ city: 'London', country: 'UK' }), []);
  assert.deepEqual(groupAreas({ country: 'USA', state: 'California', code: 'CA' }), ['Bay Area', 'Northern California', 'Southern California']);
  assert.deepEqual(groupAreas({ country: 'USA' }), []);
  for (const q of ['socal', 'so cal', 'Southern Cal']) assert.deepEqual(searchPlaces(q).areas, ['Southern California'], q);
  assert.deepEqual(searchPlaces('norcal').areas, ['Northern California']);
  const bay = searchPlaces('bay area');
  assert.deepEqual([bay.areas, bay.cities.filter((c) => c.name.startsWith('Bay Area'))], [['Bay Area'], []]);
});

test('an event in two cities is in both, for the list, the filters and the feed', () => {
  assert.deepEqual(eventPlaces({ city: 'Berkeley and London', country: 'USA' }).map((p) => [p.city, p.state, p.country]), [['Berkeley', 'California', 'USA'], ['London', '', 'UK']]);
  assert.deepEqual(eventPlaces({ city: 'Cambridge (UK) and Washington D.C.', country: 'UK' }).map((p) => `${p.city}|${p.country}`), ['Cambridge|UK', 'Washington, DC|USA']);
  for (const city of ['Berlin', '11 Asia-Pacific cities', 'Berlin and Nowhere Springs', '']) assert.deepEqual(eventPlaces({ city, country: 'Germany' }), [], city);
  const [both] = publishedEvents([{ id: 'x', title: 'Hackathon', start: '2027-01-09', end: '2027-01-09', city: 'Berkeley and London', country: 'USA', online: false, type: 'Hackathon', url: 'https://example.org' }]);
  for (const place of ['p:USA|Berkeley', 'p:UK|London', 'c:UK', 'c:USA', 's:USA|California', 'r:USA|Bay Area', 'p:USA|Berkeley and London', 'p:USA|Bay Area']) assert.ok(eventPasses(both, parseFilters({ place })), place);
  for (const place of ['c:Germany', 'r:USA|Southern California', 'p:USA|London']) assert.ok(!eventPasses(both, parseFilters({ place })), place);
});

test('the location list has every event under its closest larger city', () => {
  const at = (city, country) => ({ city, country, at: pointsOf({ city, country }), state: stateOf({ city, country }) });
  const names = (...list) => offeredPlaces(list.map(([city, country]) => at(city, country))).cities.map((c) => c.name).join('; ');
  assert.equal(names(['Berkeley', 'USA'], ['Oakland', 'USA'], ['San Francisco', 'USA'], ['Bay Area', 'USA']), 'San Francisco, CA, USA');
  assert.equal(names(['Newark', 'USA'], ['New York', 'USA'], ['Edison, NJ', 'USA']), 'New York, NY, USA');
  assert.equal(names(['Stanford', 'USA'], ['Santa Clara', 'USA']), 'San Jose, CA, USA');
  assert.equal(names(['Washington, DC', 'USA'], ['Arlington, VA', 'USA']), 'Washington, DC, USA', 'DC is there once');
  assert.equal(names(['Oakland, PA', 'USA']), 'Pittsburgh, PA, USA');
  assert.equal(names(['Milford, NH', 'USA']), 'Manchester, NH, USA', 'not Lowell, Massachusetts, which is as close');
  assert.equal(names(['Kirkland', 'USA']), 'Seattle, WA, USA');
  assert.equal(names(['Utrecht', 'Netherlands'], ['Amsterdam', 'Netherlands'], ['The Hague', 'Netherlands']), 'Utrecht, Netherlands; Amsterdam, Netherlands; The Hague, Netherlands');
  assert.equal(names(['Lagos', 'Portugal'], ['Nuremberg', 'Germany'], ['Bonn', 'Germany']), 'Lagos, Portugal; Nuremberg, Germany; Bonn, Germany');
  assert.equal(names(['Nowhere, WY', 'USA'], ['', 'USA']), 'Nowhere, WY, USA');
  const { areas, cities } = offeredPlaces([['Oakland', 'USA'], ['Bonn', 'Germany'], ['Collingwood', 'Canada']].map(([c, l]) => at(c, l)));
  assert.ok(areas.some((a) => a.name === 'Southern California') && !areas.some((a) => a.name === 'Upstate New York'));
  assert.deepEqual(offeredPlaces([]), { areas: [], cities: [] });
  // A link to one gets a preview only when the search knows it by that name.
  for (const c of cities) assert.ok(suggest(c.name).some((x) => x.name === c.name), c.name);
});

test('several places add up, in the filters, the feed and its name', () => {
  const at = (id, city, country) => ({ id, title: id, start: '2027-01-09', end: '2027-01-09', city, country, online: false, type: 'Talk', url: 'https://example.org/' + id });
  const events = publishedEvents([at('a', 'Berkeley', 'USA'), at('b', 'Atlanta', 'USA'), at('c', 'Berlin', 'Germany'), at('d', 'Santa Clara', 'USA'), at('e', 'Houston', 'USA'),
    { ...at('call', '', ''), online: true, host: 'PauseAI Georgia', organizer: 'PauseAI Berlin' }]);
  const names = (query) => events.filter((e) => eventPasses(e, parseFilters(query))).map((e) => e.id).join('');
  assert.equal(names({ place: 's:USA|California;s:USA|Georgia', online: '0' }), 'abd');
  assert.equal(names({ place: 'n:34.05,-118.24,40|Los Angeles, CA, USA;n:37.34,-121.89,40|San Jose, CA, USA', online: '0' }), 'd');
  assert.equal(names({ place: 's:USA|Texas;c:Deutschland;c:Germany', online: 'region' }), 'cecall');
  assert.equal(names({ place: 'c:Japan;c:India', online: 'region' }), '');
  assert.equal(parseFilters({ place: 'c:United States; p:USA|NYC;c:USA;' }).place, 'c:USA;p:USA|New York');
  assert.equal(calendarName(parseFilters({ place: 's:USA|California;s:USA|Georgia' })), 'AI Safety Events — California and Georgia');
  assert.equal(calendarName(parseFilters({ place: 'n:34.05,-118.24,40|Los Angeles, CA, USA;c:UK;c:Germany' })), 'AI Safety Events — Los Angeles, UK and Germany');
});

test('a rough position gets the name of the big city there', () => {
  assert.equal(cityNear([43.8, -79.3]).name.split(',')[0], 'Toronto', 'a suburb');
  assert.equal(cityNear([52.5, 13.4]).name, 'Berlin, Germany');
  assert.match(cityNear([42.3, -83.0]).name, /^Windsor, .*Canada$/, 'not Detroit across the river');
  assert.equal(cityNear([0, -140]), null, 'the open sea');
});

test('the address for a rough position takes nothing finer than a tenth of a degree', async () => {
  const { default: handler } = await import('../api/cities.js');
  const ask = (near) => { const res = { setHeader() {}, status(n) { this.code = n; return this; }, json(b) { this.body = b; return this; } }; return handler({ method: 'GET', query: { near } }, res); };
  assert.equal(ask('52.5,13.4').body.city.name, 'Berlin, Germany');
  for (const bad of ['52.5200,13.4050', '95.0,1.0', '1.0,200.0', 'x', '']) assert.equal(ask(bad).code, 400, bad);
});

test('an online event is of the chosen place when its group is there', () => {
  const from = (host) => onlineFrom({ host, title: '' });
  const near = 'n:40.71,-74.01,40|New York, NY, USA';
  for (const place of ['p:USA|New York', near, 's:USA|New York', 'c:USA']) assert.ok(isFrom(from('ControlAI NYC'), place), place);
  for (const host of ['ControlAI Wisconsin', 'DC AI Safety Collective', 'California Advocacy', 'PauseAI US', 'PauseAI Canada', 'BlueDot Impact']) {
    for (const place of ['p:USA|New York', near, 's:USA|New York']) assert.ok(!isFrom(from(host), place), `${host} at ${place}`);
  }
  assert.ok(isFrom(from('ControlAI Wisconsin'), 'c:USA') && isFrom(from('ControlAI Wisconsin'), 's:USA|Wisconsin'));
  assert.ok(!isFrom(from('PauseAI Canada'), 'c:USA') && isFrom(from('PauseAI Canada'), 'c:USA;c:Canada'));
  assert.ok(isFrom(from('DC AI Safety Collective'), 'r:USA|DC area') && !isFrom(from('DC AI Safety Collective'), 'r:USA|Bay Area'));
});

test('a protest or an action counts from a drive away, other events do not', () => {
  const at = (type, city) => ({ type, country: 'USA', city, at: pointsOf({ city, country: 'USA' }) });
  const vigil = at('Protest', 'Sacramento');
  for (const place of ['p:USA|Berkeley', 'p:USA|San Jose', 'r:USA|Bay Area', 'n:37.87,-122.27,40|Berkeley, CA, USA']) assert.ok(isDrive(vigil, place), place);
  for (const place of ['', '@online', 'c:USA', 's:USA|Nevada', 'p:USA|Los Angeles', 'r:USA|Southern California', 'n:37.87,-122.27,16|Berkeley, CA, USA']) assert.ok(!isDrive(vigil, place), place);
  assert.ok(isDrive(at('Action', 'Sacramento'), 'p:USA|Berkeley'));
  assert.ok(!isDrive(at('Meetup', 'Sacramento'), 'p:USA|Berkeley'));
});

test('a city is never put into another state', () => {
  assert.ok(distanceKm(spot('Oakland, PA', 'USA'), spot('Pittsburgh', 'USA')) < 10, 'the part of Pittsburgh, not the one in California');
  assert.ok(distanceKm(spot('Oakland', 'USA'), spot('San Francisco', 'USA')) < 20);
  assert.equal(spot('Oakland, OH', 'USA'), undefined, 'better no point than a wrong one');
  assert.ok(distanceKm(spot('Portland, Maine', 'USA'), [43.66, -70.26]) < 10);
  assert.equal(cityOfGroup('Milford', 'USA', 'ControlAI New Hampshire'), 'Milford, NH');
  for (const [city, host] of [['Milford', 'ControlAI'], ['Milford', 'ControlAI Connecticut'], ['Chicago', 'ControlAI Wisconsin'], ['Bay Area', 'PauseAI Texas'], ['', 'ControlAI Ohio']]) assert.equal(cityOfGroup(city, 'USA', host), city, host);
  const [e] = publishedEvents([{ id: 'm', title: 'ControlAI New Hampshire Meetup', start: '2027-01-19', end: '2027-01-19', city: 'Milford', country: 'USA', online: false, type: 'Meetup', organizer: 'ControlAI New Hampshire', url: 'https://example.org/m' }]);
  assert.deepEqual([e.city, e.state, e.at], ['Milford, NH', 'New Hampshire', [[42.83, -71.65]]]);
});
