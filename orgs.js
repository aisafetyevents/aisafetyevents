// Organizations with their own link: aisafetyevents.com/<slug> shows every event that organization endorses.
//
//   slug          the link. Printed on QR codes and flyers, so never change it once it is in use.
//   name          the running organization exactly as lib/org.js names it. Can change; the link stays the same.
//   short         optional shorter name for tight spots such as "endorsed by STAIR"
//   hue           optional color for its name, 0 to 359 around the color wheel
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
  { slug: 'stair', name: 'Stop The AI Race', short: 'STAIR', hue: 310 },
  { slug: 'pauseai', name: 'PauseAI Global', hue: 350 },
  { slug: 'pauseai-us', name: 'PauseAI US', hue: 205 },
  { slug: 'controlai', name: 'ControlAI', hue: 150 },
  { slug: 'firebell', name: 'Firebell', hue: 55 },
  { slug: 'stop-ai', name: 'Stop AI', hue: 25 },
  { slug: 'ban-rsi', name: 'Ban RSI', hue: 95 },
  { slug: 'iaseai', name: 'IASEAI', hue: 185 },
  { slug: 'bluedot', name: 'BlueDot Impact', short: 'BlueDot', hue: 225 },
  { slug: 'cea', name: 'Centre for Effective Altruism', short: 'CEA', hue: 265 },
];
