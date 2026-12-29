// Organizations with their own link: aisafetyevents.com/<slug> shows every event that organization endorses.
//
//   slug          the link. Printed on QR codes and flyers, so never change it once it is in use.
//   name          the running organization exactly as lib/org.js names it. Can change; the link stays the same.
//   short         optional shorter name for tight spots such as "endorsed by STAIR"
//   hue           optional color for its name, 0 to 359 around the color wheel
//   color         optional primary brand color, as a hex value. The calendar uses it for that organization's events.
//   endorsesOrgs  slugs of other organizations whose events it endorses. Not passed on: if A lists B and
//                 B lists C, A does not endorse C's events unless A lists C too.
//   include       ids of single events it also endorses
//   exclude       ids of single events it does not endorse, though they would count by the rules above. Also use
//                 this for an event the site wrongly credits to it; organizations that endorse it must exclude the
//                 event too.
//
// The three lists are optional. An organization endorses the events it runs without listing them.
// Event ids are the "id" field in /api/events. They contain the date and title, so a rescheduled event
// gets a new one and its entries here need updating.
// Only add an endorsement the organization itself asked for.
export default [
  { slug: 'stair', name: 'Stop The AI Race', short: 'STAIR', hue: 0, color: '#d62828' },
  { slug: 'pauseai', name: 'PauseAI Global', hue: 32, color: '#ff9416' },
  { slug: 'pauseai-us', name: 'PauseAI US', hue: 32, color: '#ff9416' },
  { slug: 'controlai', name: 'ControlAI', hue: 168, color: '#01d1ac' },
  { slug: 'firebell', name: 'Firebell', hue: 4, color: '#cf4840' },
  { slug: 'stop-ai', name: 'Stop AI', hue: 0, color: '#3a3a3a' },
  { slug: 'ban-rsi', name: 'Ban RSI', hue: 95 },
  { slug: 'iaseai', name: 'IASEAI', hue: 192, color: '#006a86' },
  { slug: 'bluedot', name: 'BlueDot Impact', short: 'BlueDot', hue: 226, color: '#011664' },
  { slug: 'cea', name: 'Centre for Effective Altruism', short: 'CEA', hue: 216, color: '#285aa9' },
];
