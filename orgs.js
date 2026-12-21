// Organizations with their own link: aisafetyevents.com/<slug> shows every event that organization endorses.
//
//   slug          the link. Printed on QR codes and flyers, so never change it once it is in use.
//   name          the running organization exactly as lib/org.js names it. Can change; the link stays the same.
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
  { slug: 'stair', name: 'STAIR' },
  { slug: 'pauseai', name: 'PauseAI' },
  { slug: 'controlai', name: 'ControlAI' },
  { slug: 'firebell', name: 'Firebell' },
  { slug: 'stop-ai', name: 'Stop AI' },
  { slug: 'ban-rsi', name: 'Ban RSI' },
  { slug: 'iaseai', name: 'IASEAI' },
  { slug: 'bluedot', name: 'BlueDot Impact' },
  { slug: 'cea', name: 'Centre for Effective Altruism' },
];
