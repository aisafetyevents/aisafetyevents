// Published rows as the site and the calendar feed show them, with duplicate listings collapsed.
import { publishedEvents } from './calendar.js';
import { collapseDuplicates } from './dedupe.js';
import ORGS from '../orgs.js';

export function listedEvents(rows, orgs = ORGS) {
  return publishedEvents(collapseDuplicates(rows).events, orgs);
}
