import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostOrg, displayOrg, canonicalOrg, stripSourceSuffix } from '../lib/org.js';

test('PauseAI groups outside the USA are PauseAI Global', () => {
  for (const organizer of [
    'PauseAI Sverige', 'PauseAI UK', 'PauseAI Belgium', 'PauseAI en Español',
    'PauseAI Australia', 'PauseAI Switzerland', 'Pause-AI Stuttgart', 'PauseAI Montréal',
    'PauseAI', 'PauseAI Australia and AI Safety ANZ', 'Pause IA France',
  ]) {
    assert.equal(hostOrg({ organizer }), 'PauseAI Global', organizer);
  }
});

test('PauseAI US is its own organization', () => {
  for (const organizer of ['PauseAI US', 'PauseAI USA', 'PauseAI NYC', 'PauseAI Phoenix', 'PauseAI Texas', 'PauseAI St. Louis']) {
    assert.equal(hostOrg({ organizer }), 'PauseAI US', organizer);
  }
  const is = (event, want) => assert.equal(hostOrg(event), want, JSON.stringify(event));
  is({ organizer: 'PauseAI', country: 'USA' }, 'PauseAI US');
  is({ organizer: 'PauseAI', country: 'United States' }, 'PauseAI US');
  is({ organizer: 'PauseAI', country: 'Germany', source: 'PauseAI US' }, 'PauseAI Global');
  is({ organizer: 'PauseAI', title: 'PauseAI Boise: First Call' }, 'PauseAI US');
  is({ organizer: 'PauseAI', title: 'PauseAI Hungary: First Country Call', source: 'luma.com/PauseAI' }, 'PauseAI Global');
  is({ organizer: 'PauseAI', title: 'Monthly Call', source: 'PauseAI US' }, 'PauseAI US');
  is({ organizer: '', title: 'Monthly Call', source: 'PauseAI NYC (Meetup ICS)' }, 'PauseAI US');
  is({ organizer: 'PauseAI', title: 'Monthly Call', source: 'luma.com' }, 'PauseAI Global');
  is({ organizer: 'PauseAI UK', country: 'USA' }, 'PauseAI Global');
  is({ organizer: 'PauseAI Global', country: 'USA' }, 'PauseAI Global');
  is({ organizer: 'People for a Pause', country: 'USA' }, 'People for a Pause');
});

test('ControlAI, Stop The AI Race, Stop AI, Ban RSI, Firebell, IASEAI and named labs normalize', () => {
  assert.equal(hostOrg({ organizer: 'ControlAI San Francisco Citizen Group' }), 'ControlAI');
  assert.equal(hostOrg({ organizer: 'ControlAI NYC' }), 'ControlAI');
  assert.equal(hostOrg({ organizer: 'ControlAI Seattle Citizen Group' }), 'ControlAI');
  assert.equal(hostOrg({ organizer: "ControlAI Philadelphia Citizens' Group" }), 'ControlAI');
  assert.equal(hostOrg({ organizer: 'Stop The AI Race' }), 'Stop The AI Race');
  assert.equal(hostOrg({ organizer: 'STAIR' }), 'Stop The AI Race');
  assert.equal(displayOrg({ organizer: 'STAIR' }), 'Stop The AI Race');
  assert.equal(hostOrg({ organizer: 'CEA' }), 'Centre for Effective Altruism');
  assert.equal(displayOrg({ organizer: 'CEA' }), 'Centre for Effective Altruism');
  assert.equal(hostOrg({ organizer: 'Stop AI .live' }), 'Stop AI');
  assert.equal(hostOrg({ organizer: 'Stop AI' }), 'Stop AI');
  assert.equal(hostOrg({ organizer: 'Ban RSI Bay Area' }), 'Ban RSI');
  assert.equal(hostOrg({ organizer: 'Firebell' }), 'Firebell');
  assert.equal(hostOrg({ organizer: 'Firebell (Katja)' }), 'Firebell');
  assert.equal(hostOrg({ organizer: 'Katja', source: 'Firebell' }), 'Firebell');
  assert.equal(hostOrg({ organizer: 'Firebell', source: 'firebell.ai' }), 'Firebell');
  assert.equal(hostOrg({ organizer: 'International Association for Safe & Ethical AI' }), 'IASEAI');
  assert.equal(hostOrg({ organizer: 'International Association for Safe and Ethical AI' }), 'IASEAI');
  assert.equal(hostOrg({ organizer: 'BlueDot Impact' }), 'BlueDot Impact');
  assert.equal(hostOrg({ organizer: 'Centre for Effective Altruism' }), 'Centre for Effective Altruism');
});

test('empty organizers fall back to a cleaned source, or Other for aggregators', () => {
  assert.equal(stripSourceSuffix('PauseAI Sverige (Luma ICS)'), 'PauseAI Sverige');
  assert.equal(hostOrg({ organizer: '', source: 'PauseAI Sverige (Luma ICS)' }), 'PauseAI Global');
  assert.equal(hostOrg({ organizer: '', source: 'UChicago AI Safety (Google Calendar ICS)' }), 'UChicago AI Safety');
  assert.equal(hostOrg({ organizer: '', source: 'Vancouver ASI existential risk discussion (Meetup ICS)' }), 'Vancouver ASI existential risk discussion');
  for (const source of [
    'allai.events', 'aisafety.com/events', 'aisafety.com/training', 'lesswrong.com',
    'LessWrong events', 'meetup.com', 'luma.com', 'indybay.org', 'AI Conference Finder',
  ]) {
    assert.equal(hostOrg({ organizer: '', source }), 'Other', source);
  }
});

test('row metadata keeps the specific chapter name', () => {
  assert.equal(displayOrg({ organizer: 'PauseAI UK', source: 'pauseai.uk' }), 'PauseAI UK');
  assert.equal(displayOrg({ organizer: 'Katja', source: 'Firebell' }), 'Firebell');
  assert.equal(displayOrg({ organizer: '', source: 'allai.events' }), '');
  assert.equal(canonicalOrg('AI Safety Berlin'), 'AI Safety Berlin');
});
