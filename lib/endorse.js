import ORGS from '../orgs.js';
import { hostOrg } from './org.js';

// Slugs of the organizations that endorse an event.
export function endorsers(event, orgs = ORGS) {
  // Anyone can type any organizer into the public form, so a posted event only counts where an org includes it by id.
  const host = event.via === 'post' ? undefined : orgs.find((o) => o.name === hostOrg(event));
  return orgs
    .filter((o) => !o.exclude?.includes(event.id)
      && (o === host || o.include?.includes(event.id) || (host && o.endorsesOrgs?.includes(host.slug))))
    .map((o) => o.slug);
}
