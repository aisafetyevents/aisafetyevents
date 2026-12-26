import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceKm, groupPlaces, isNear, nearPlace, onlineFrom, pointsOf, stateOf, suggest, suggestCountries, suggestStates } from '../lib/geo.js';
import { buildCalendar, calendarName, eventPasses, parseFilters } from '../lib/calendar.js';

const spot = (city, country) => pointsOf({ city, country })[0];

test('the cities in the listings are found, in the right country', () => {
  const places = [['Amsterdam', 'Netherlands'], ['Annapolis', 'USA'], ['Bay Area', 'USA'], ['Bengaluru', 'India'], ['Brøndby', 'Denmark'], ['Canberra', 'Australia'],
    ['Davos', 'Switzerland'], ['Edison, NJ', 'USA'], ['Freiburg', 'Germany'], ['Geneva', 'Switzerland'], ['Göteborg', 'Sweden'], ['Hostačov', 'Czech Republic'],
    ['Kirkland', 'USA'], ['Lagos', 'Portugal'], ['Montreal', 'Canada'], ['New York', 'USA'], ['Reykjavik', 'Iceland'], ['Royal Tunbridge Wells', 'UK'],
    ['Sacramento', 'USA'], ['Vila Nova de Gaia', 'Portugal'], ['Wadern', 'Germany'], ['Washington, DC', 'USA']];
  for (const [city, country] of places) assert.ok(spot(city, country), `${city}, ${country}`);
  assert.ok(distanceKm(spot('Cambridge', 'UK'), spot('London', 'UK')) < 90);
  assert.ok(distanceKm(spot('Cambridge', 'USA'), spot('Boston', 'USA')) < 10);
  assert.ok(distanceKm(spot('Lagos', 'Portugal'), spot('Lisbon', 'Portugal')) < 250);
});

test('an event in two cities has both points, and an unknown place has none', () => {
  assert.equal(pointsOf({ city: 'Tübingen and Berlin', country: 'Germany' }).length, 2);
  assert.equal(pointsOf({ city: 'Berkeley and London', country: 'USA' }).length, 2);
  assert.ok(distanceKm(pointsOf({ city: 'Berkeley and London', country: 'USA' })[1], spot('London', 'UK')) < 1, 'the London in the UK, not the one in Ohio');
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
  for (const [typed, name] of [['cologne', 'Köln, Germany'], ['gothenburg', 'Göteborg, Sweden'], ['bangalore', 'Bengaluru, India'], ['nyc', 'New York, NY, USA'],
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
    ['AI Safety Poland (hosted by Jakub Krys and AI Safety Poland)', 'Poland'],
    // Words, surnames and names that several places share.
    ['Lens Academy', ''], ['Arcadia Impact', ''], ['AI Safety Reading Group', ''], ['Georgia State University', ''], ['Ben Jordan', ''], ['join us', ''], ['PauseAI en Español', ''],
    ['BlueDot Impact', ''], ['', '']]) assert.equal(at(name), want, name);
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
