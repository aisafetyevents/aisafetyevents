// The page a visitor opens for an event. On a phone the Google Calendar app takes over Google's own event pages and then
// cannot open an event of a calendar the visitor does not have. So such an event leads to the page of the group's website
// that shows the same calendar. The stored address stays Google's, because the run recognizes the event by it.
const GROUP_PAGES = {
  '24db6e4f75a3f41c70a5001e1ec9eb278705a03491db2b4c436e21bb95e578ed': 'https://www.pauseai.cz/udalosti/calendar', // read through pauseai.info
  c_71affa9d6e2baa9d301ea12f61df9c022a70abcd6d60f74327613c4145eb9d2f: 'https://uchicagoaisafety.com/events',
  c_30fd9569f750ccfb1d8fcacd354e814213f016626f94a1848b8dee1a07e06513: 'https://tartanconnect.cmu.edu/casi/home/',
  e11a0576562133f0383f64cbca8dad84b0de285f16008b48eed6e80ea3d1f468: 'https://mitaialignment.org/events/',
  '618bbcf698f91585f2ddc6b63d0be8581ad29076729401bb8e87809a44d62164': 'https://aished.org/',
  'dae098c2b2bee1021376a1b31b0f124af5e74a6e00d3b23a61deaa744f71e0f3': 'https://www.aisafetyaachen.org/',
  '294b84066c1aa0082f0c67eaa9d434344961b11b3c80a41b934f4453bc668e7b': 'https://www.aisi.dev/',
  c_1850c22d1fac8b08b5847a3d41089f2046c946c21e562b63efb5fb085e10c3e9: 'https://aialignmentillinois.org/',
  c_992469c1c480dfe373c829ec7ee02fda1c89c676f3162cf672d5d7a8292f9690: 'https://ai-risk.berkeley.edu/speaker-series.html',
  '486927752eaec279ce49734cb5a35dda803140e25ab0aebd3a214ee2bfab158e': 'https://aisafetyuci.org/',
  '96e81bf31c8fc3eb617f1cfc9f5db3adaf7519d5362868f8b339b0a1bcd49ba2': 'https://safeaipenn.org/',
  'vaisi.club': 'https://vaisi.substack.com/',
};

// Calendar ids are written with their ending here or shortened to "@g", so only the part before the @ counts.
const pageOf = (calendar) => {
  const id = String(calendar || '').split('@')[0];
  return Object.hasOwn(GROUP_PAGES, id) ? GROUP_PAGES[id] : '';
};

// The address to show, or '' for a Google Calendar nobody has given a page yet: no link is better than one that fails.
export function eventLink(url) {
  let x;
  try { x = new URL(url); } catch { return url; }
  if (!/^(calendar\.google\.com|(www\.)?google\.com)$/.test(x.hostname) || (x.hostname !== 'calendar.google.com' && !x.pathname.startsWith('/calendar'))) return url;
  const feed = x.pathname.match(/\/ical\/([^/]+)\//);
  if (feed) return pageOf(decodeURIComponent(feed[1]));
  // An event's address holds "<event id> <calendar id>".
  return pageOf(Buffer.from(x.searchParams.get('eid') || '', 'base64').toString('utf8').split(' ')[1]);
}
