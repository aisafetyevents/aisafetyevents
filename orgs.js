// Organizations that have a short link on the site, such as aisafetyevents.com/stair.
// The link opens the normal calendar showing only the events that org endorses.
//
// To add an org, add an entry and open a pull request:
//   slug        the link, lower-case letters, digits and dashes: "stair" gives aisafetyevents.com/stair
//   name        shown on the page
//   organizers  organizer names whose events count as endorsed (the org's own events); case and punctuation are ignored
//   sources     names from sources.json whose events all count as endorsed (the org's own calendar)
//   events      ids of other events the org endorses; the id is the "id" field in /api/events,
//               for example "2027-01-06-stop-the-ai-race-sf-in-person-meeting"
export default [
  {
    slug: 'stair',
    name: 'Stop The AI Race',
    organizers: ['Stop The AI Race', 'StopTheAIRace', 'STAIR'],
    sources: ['Stop The AI Race (Luma ICS)'],
    events: [],
  },
];
