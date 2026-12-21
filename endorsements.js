// Events an organization endorses but does not host.
//
// An org's own events already appear under its filter and its short link (aisafetyevents.com/stair).
// List an event id here to also show it there, with an "Endorsed by" label on the event.
//
//   key    the organization exactly as it appears in the site's organization filter: "STAIR", "PauseAI", ...
//   value  event ids; the id is the "id" field in /api/events,
//          for example "2027-01-06-stop-the-ai-race-sf-in-person-meeting"
//
// To change this list, edit it and open a pull request. Only add an endorsement the org itself asked for.
export default {
  // STAIR: ['2027-02-13-example-event-id'],
};
