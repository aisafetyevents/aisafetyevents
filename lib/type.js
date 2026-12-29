// What kind of event it is: one of ten types, the same for the filter on the page, the calendar feed and /api/v1/events.
// The model that reads the sources chooses the type by these meanings, and it does not choose alike on every run. So where
// the title says plainly what an event is, the title decides (typeOf).
export const TYPE_MEANING = {
  Conference: 'a conference, summit, symposium or unconference with a program of several sessions',
  Workshop: 'a workshop or seminar where people work on a subject together, for up to a week, also one that belongs to a conference',
  Talk: 'a talk, panel, interview, webinar, question and answer or info session, or film screening',
  Meetup: 'a social, coworking, reading or discussion group, or a meeting or call of the members, volunteers or newcomers of a group',
  Course: 'a course, bootcamp or school that teaches a subject',
  Fellowship: 'a fellowship, residency or mentored research program that people apply to',
  Competition: 'a hackathon, research sprint or contest',
  Protest: 'a protest, march, rally, demonstration or picket',
  Action: 'campaign work: flyering, tabling, canvassing, calling or writing to lawmakers, lobbying, public comment',
  Other: 'only when none of these fits',
};
export const TYPES = Object.keys(TYPE_MEANING);

// "talk" and "talks" are Talk. '' for a word that is no type.
export const typeName = (word) => {
  const w = String(word || '').trim().toLowerCase();
  return TYPES.find((t) => [t.toLowerCase(), t === 'Other' ? 'others' : t.toLowerCase() + 's'].includes(w)) || '';
};

const HACKATHON = /\b(hackathon|research sprint)\b/i;
// A meeting or an info evening about a protest or a hackathon is not one.
const ABOUT = /\b(planning|planer\w*|prep\w*|meeting|meetup|möte|call|briefing|training|workshop|social|debrief|table|tabling|outreach|flyer\w*|flyering|sign[- ]making|poster|info|q&a|ceremony|talk|screening)\b/i;
const PROTEST = /\b(protests?|rally|demonstration\w*|demo vor|picket|march (to|for|on|against)\b|manifestación|concentración|manifestation)/i;
const CAMPAIGN = /\b(flyer(ing|s)?|leafleting|canvass(ing)?|tabling|public comment|phone ?bank(ing)?|lobby(ing)?|call squad|call-in)\b/i;
const MEETUP = /\b(co-?working|meet-?up|reading (group|club)|book club|discussion group|social|stammtisch|setkání|dinner|(all-hands|team|member|members|onboarding|mass|general) (call|meeting|assembly)|all-hands)\b/i;
const TEACHES = /\b(training and certification|certification program(me)?)\b/i;

export function typeOf({ title, type, start, end }) {
  const t = String(title || '').replace(/^cancell?ed:?\s*/i, '');
  const given = TYPES.includes(type) ? type : 'Other';
  if (['Workshop', 'Other', 'Meetup'].includes(given) && HACKATHON.test(t) && !ABOUT.test(t)) return 'Competition';
  if (['Action', 'Other', 'Meetup'].includes(given) && PROTEST.test(t) && !ABOUT.test(t)) return 'Protest';
  if (['Other', 'Meetup', 'Protest'].includes(given) && CAMPAIGN.test(t)) return 'Action';
  if (given === 'Other' && MEETUP.test(t)) return 'Meetup';
  if (given === 'Fellowship' && TEACHES.test(t)) return 'Course';
  // Four weeks are no workshop.
  if (given === 'Workshop' && Date.parse(end) - Date.parse(start) > 7 * 864e5) return 'Course';
  return given;
}

// Courses, fellowships and whatever else lasts more than a week. Lists show them below what people can simply go to.
// Meetups, protests and actions never do. isProgram in lib/home.html is the same.
export function isProgram({ type, start, end, duration = '' }) {
  const span = Math.round((Date.parse(end || start) - Date.parse(start)) / 864e5);
  const long = span > 0 || /\b(?!1[\s-]*day)\d+[\s-]*(day|week|month|year)/i.test(duration);
  return !['Meetup', 'Protest', 'Action'].includes(type) && (span > 7 || ((type === 'Course' || type === 'Fellowship') && long)
    || (!span && /\b(\d+[\s-]*(month|year)|(?!1[\s-]*week)\d+[\s-]*week)/i.test(duration)));
}

// The color of a type, as KIND in lib/home.html: --meet, --act, --talk and --learn. Any other type is --other.
export const KIND = { Meetup: 'meet', Protest: 'act', Action: 'act', Conference: 'talk', Workshop: 'talk', Talk: 'talk', Course: 'learn', Fellowship: 'learn', Competition: 'learn' };
