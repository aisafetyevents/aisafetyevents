// Which organizations endorse an event they do not host. The list lives in endorsements.js.
import LIST from '../endorsements.js';

// { org: [ids] } -> Map(id -> [orgs]); skips anything that is not a list of id strings.
export function index(list = LIST) {
  const byId = new Map();
  for (const [org, ids] of Object.entries(list && typeof list === 'object' ? list : {})) {
    const name = String(org).trim();
    if (!name || !Array.isArray(ids)) continue;
    for (const id of ids) {
      if (typeof id !== 'string' || !id) continue;
      const orgs = byId.get(id) || [];
      if (!orgs.includes(name)) orgs.push(name);
      byId.set(id, orgs);
    }
  }
  return byId;
}

const INDEX = index();
export const endorsedBy = (id, byId = INDEX) => byId.get(id) || [];
