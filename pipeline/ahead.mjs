// Reads several sources at a time, while the run still handles their events one source after another, in the order of
// sources.json. Which source comes first decides which listing of an event is kept, so that order has to stay.

// Starts job(item) for a few items at a time. The function it returns gives the result for one item, or throws its error.
export function readAhead(items, width, job) {
  const done = items.map(() => { const d = {}; d.promise = new Promise((resolve) => { d.resolve = resolve; }); return d; });
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      // An error is kept as a result, because nobody may be waiting for this item yet.
      try { done[i].resolve({ value: await job(items[i]) }); } catch (error) { done[i].resolve({ error }); }
    }
  };
  for (let i = 0; i < Math.min(width, items.length); i++) worker();
  return async (i) => {
    const r = await done[i].promise;
    if ('error' in r) throw r.error;
    return r.value;
  };
}

const siteOf = (url) => {
  const host = new URL(url).host.replace(/^www\./, '');
  return /(^|\.)(luma\.com|lu\.ma)$/.test(host) ? 'luma' : host;
};

// One request at a time for each site, with a pause after it. More than half of the calendars are on Luma, which refuses
// a reader that asks too fast.
export function oneAtATime(job, { pauseMs = 300 } = {}) {
  const last = new Map();
  return (src) => {
    const site = siteOf(src.url);
    const turn = (last.get(site) || Promise.resolve()).then(() => job(src));
    last.set(site, turn.catch(() => {}).then(() => new Promise((next) => setTimeout(next, pauseMs))));
    return turn;
  };
}
