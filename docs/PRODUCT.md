# Product principles

**The goal:** the one place where people find AI safety events, anywhere in the world. Nobody should miss an event because it was not here, or go to one that was listed wrongly.

**Who it is for:** someone who wants to know what is on near them or online, often on a phone and for the first time. Also organizers, who want their events found without extra work.

## What belongs here

The rule the pipeline and the public form use is `POLICY` in `lib/llm.js`. That text decides; this is the idea behind it.

- Yes: technical safety, alignment, governance and policy, existential risk, and advocacy about those risks. Small counts: a reading group, a student club, a flyering afternoon or a protest is as welcome as a conference.
- Yes, too: related public events and protests about AI, such as one against AI data centers (Michael, 29 December 2026).
- No: general AI meetups, product and marketing events, compliance webinars, and classes on using AI tools safely.
- No: private events, which the public cannot join (Michael, 29 December 2026). That is one by invitation only, for delegates or accredited organizations, or only for people in a certain post or who finished a certain course, such as the UN's Global Dialogue on AI Governance. An event with a ticket, a registration, an application or the host's approval stays, and so does a protest outside a private event.
- In doubt, an event of an AI safety group is listed. An event from a general list, such as LessWrong or a list of AI conferences, needs a clear link to AI safety.
- The site takes no side between the groups it lists.
- A close call goes to Michael in an issue, as in #24.

## Groups near a place

When a visitor chooses a city or area, the calendar also names active AI safety groups there, even if they have no event posted right now. A group is listed when it is on a public page we can open, or when it has a recent or upcoming event on this site. The list stays closed until it is opened. Each row has the name, which leads to the website, a short type, the city, and a public contact only when one is listed. The site does not invent a contact, and it does not rank one group above another.

## The Take action page

`/action` is one short page beside the calendar, not a directory of AI safety resources: AISafety.com is that (Michael, 26 December 2026). Its rows are in `actions.js`.

- Yes: a working tool with which anyone can call or email a representative about AI risk, or a statement open for anyone to sign. It is free, and the group behind it is known.
- No: fundraising, closed petitions, general advice, tools of a political party, and pages for a single bill that is about to lapse.
- Every row says who runs the tool and what it asks for. The site does not endorse one over another.

## How to decide

1. **Right before complete.** A wrong date sends someone to an empty room. If the date is not final or the organizer's page cannot be opened, leave the event out and say so.
2. **The organizer's page is the truth.** When sources disagree, it wins.
3. **Local time.** An event in a city has that city's date and time. An online event is stored in the organizer's zone and shown in the visitor's. If the time zone is unclear, the page shows the time as written and does not convert it.
4. **A calendar before single events.** One calendar brings every later event with it. A single event found by hand is also a lead: look for the calendar behind it.
5. **Never lose an event silently.** A source that fails, shrinks or cannot be read has to show up in "Source health".
   The same goes for a date that a source contradicts: the run corrects it or reports it in "Dates to check".
   Coverage has a number too: how many active AI safety communities are read, in the issue "Communities whose events may be missing".
6. **Say that it is cancelled.** A cancelled event stays, with `Cancelled: ` before its title, so that people who planned to go find out.
7. **Two events are not one.** The same title in two cities is two events. Two listings of one event are one.
8. **Fix the cause.** When a listing is wrong, correct what made it wrong, not only that row.

## Descriptions

An event has one or two plain sentences on what happens there, made only from the organizer's own words, without praise. They name no day, time, place or price: those have fields of their own that are kept right. An event whose organizer says nothing has no description, because an invented one would be worse.

## Promises to organizers

- A short link such as `/stair` never changes once it is in use. It is printed on flyers.
- The page of an event always leads to the organizer's own page first. It is there to be found and shared, not to replace theirs.
- An organization endorses its own events and what it asked to endorse. Nobody adds an endorsement on its behalf.
- Posting one event is free and needs no account.
- Someone who wants mail about events near them can ask for it, confirm the address, and stop from any message.

## Promises to sites that use the list

- LessWrong and others may build the list into their sites. Under `/api/v1` nothing that is there goes away, changes its name or gets another meaning. What has to change gets a new address, `/api/v2`, and the old one goes on.
- `/developers` says plainly how the list is made, how old the site is and where it can be wrong.
