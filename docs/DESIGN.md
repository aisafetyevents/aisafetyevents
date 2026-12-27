# Design principles

**The feeling:** calm and minimal, like Google Calendar with less on it (Michael, 25 December 2026). The page should be comfortable to use and quiet to look at, and the events should be the loudest thing on it.

## How to decide

1. **The calendar comes first.** Someone who opens the site sees the heading, one sentence and then events, not an introduction.
2. **Phone first.** Every change has to work on a screen 360 pixels wide. Nothing scrolls sideways.
3. **Controls look like controls.** The location used to be a line in the headline, and visitors did not see that it could be tapped (#27). Calm does not mean hidden.
4. **Few controls in view.** Location, Filters, and Calendar or List. The location list opens as countries, USA first and the others by name. A country with several places opens in place when it is tapped, the USA into its states and a state into its cities, and each level can be chosen whole. There is no control for the time zone: every time names its zone beside it, as in "7:00 PM ET", on every screen (Michael, 26 December 2026). An online event has the time of the visitor's device, an event in person the time at the place, and "local time" where the organizer names no zone. Anything else goes inside one of those. Before adding a button, look for one to take away. Subscribe has one place, at the bottom, so that nothing stands between the calendar and the events.
5. **Events read as a schedule.** The weekday and date stand in a narrow column on the left, the events of that day beside them. Today is a filled blue circle, a chosen day a light blue one, in the calendar and in the schedule alike. The list names each month as it starts.
6. **Details on demand.** A row shows time, name, place and host. The rest appears when it is opened.
7. **In person comes first.** Within a day, events in person always stand above online ones, whatever the time, and they look the stronger of the two: a soft blue block, a solid dot, a medium title and the place in full ink. Online is a plain row with a hollow dot (Michael, 26 December 2026). "In person" means where the visitor is looking.
   With a place chosen, the month and each month of the list have three parts: in person, online from groups in this region, and online worldwide. The region of an online event is that of the group behind it, read from the group's name (`groupPlaces` in `lib/geo.js`). Where that is not known, the event is worldwide. In Filters, each of the two online parts has its own switch while a place is chosen; both start on (Michael, 27 December 2026).
8. **Plain words.** Short labels, sentence case, no slogans and no filler. An empty or failed page says what happened and what to do.
9. **Every view is a link.** Location, filters and view are in the address, and each event and place has a page, so that people can share what they see.

## Details to keep

- Colors, spacing and type come from the variables and classes at the top of `lib/home.html`. Use those before adding new ones. `public/page.css` has the same colors for the pages written on the server: change both together.
- Use the width there is. On a phone the controls and the rows reach from edge to edge; on a computer (from 1100 pixels) the month fills the window, its days name their events, and the schedule scrolls in a column beside it, so the month is never small (Michael, 26 December 2026). An event in person is a filled block there too, an online one a plain line with a hollow dot, and in person stays on top. Between 900 and 1100 pixels a small month with dots stands beside the events. Headings, rows and controls share the same left edge. Nothing huddles in the middle, and there is air between the parts.
- The page opens with its heading, "AI safety events", on one line with "Post an event", and one grey sentence that says what the site is, because search engines and first-time visitors need both. They stay small: no logo, no picture, no second sentence. The controls and the calendar follow at once. The address, aisafetyevents.com, is small and grey at the very bottom.
- The footer opens with "Take action", which leads to `/action`, and "Events by place", which leads to the page with every place. They stand side by side and are larger than all other text there (Michael, 26 December 2026). The next events as a plain list, mostly there for search engines, take one closed line. No list of places on the homepage: the location picker is that list (Michael, 26 December 2026).
- Plain surfaces. The month and the events lie on the page and are parted by thin lines. Only something that opens over the page, such as a sheet, is a card. The one fill in the schedule is the soft blue of an event in person. No pills, no icon that only repeats its label, no coloured stripes. Corners are small: 4 pixels on controls, 8 on a sheet.
- Controls have a thin outline and no fill. Only the one main button of a view is filled. The chosen half of a switch such as Calendar or List has the light blue of a chosen day.
- Text starts at the left edge, also at the bottom of the page. Headings are regular or medium weight and only a little larger than the text; size and space do the work, not bold.
- One accent, blue, for links, today, the main button, a switch that is on and an in-person event. There is no second color, and no meaning depends on color alone.
- Light and dark both have to look finished.
- System fonts, no frameworks, no build step, and no scripts from other sites.
- Everything works with a keyboard and has a name a screen reader can say. Motion stops for people who turned it off.
