# Design principles

**The feeling:** calm and minimal. The page should be comfortable to use and quiet to look at, and the events should be the loudest thing on it.

## How to decide

1. **The calendar comes first.** Someone who opens the site sees the heading, one sentence and then events, not an introduction.
2. **Phone first.** Every change has to work on a screen 360 pixels wide. Nothing scrolls sideways.
3. **Controls look like controls.** The location used to be a line in the headline, and visitors did not see that it could be tapped (#27). Calm does not mean hidden.
4. **Few controls in view.** Location, Filters, and Calendar or List. In the location list USA comes first, then the other countries by name. The time zone is part of the line about online events. Anything else goes inside one of those. Before adding a button, look for one to take away. Subscribe has one place, at the bottom, so that nothing stands between the calendar and the events.
5. **Details on demand.** A row shows time, name, place and host. The rest appears when it is opened.
6. **In person and online are easy to tell apart.** A solid dot is in person where the visitor is looking, a hollow dot is online, in the calendar and beside each event.
7. **Plain words.** Short labels, sentence case, no slogans and no filler. An empty or failed page says what happened and what to do.
8. **Every view is a link.** Location, filters and view are in the address, and each event, place and organizer has a page, so that people can share what they see.

## Details to keep

- Colors, spacing and type come from the variables and classes at the top of `lib/home.html`. Use those before adding new ones. `public/page.css` has the same colors for the pages written on the server: change both together.
- Use the width there is. On a phone the controls and the rows reach from edge to edge; on a wide screen the calendar stands beside the events. Headings, rows and controls share the same left edge. Nothing huddles in the middle, and there is air between the parts.
- The page opens with its heading, "AI safety events", and one grey sentence that says what the site is, because search engines and first-time visitors need both. They stay small: no logo, no picture, no second sentence. The controls and the calendar follow at once. The address, aisafetyevents.com, is small and grey at the very bottom.
- Links that are mostly there for search engines, such as the places, the organizers and the next events as a plain list, stand below everything else and are real pages a visitor can use.
- Plain surfaces. The month and the events lie on the page and are parted by thin lines. Only something that opens over the page, such as a sheet, is a card. No pills, no icon that only repeats its label, no coloured stripes.
- One accent, blue, for links, today and the dot of an in-person event. The main button is the color of the text. The only other color is the green of a switch that is on, and no meaning depends on color alone.
- Light and dark both have to look finished.
- System fonts, no frameworks, no build step, and no scripts from other sites.
- Everything works with a keyboard and has a name a screen reader can say. Motion stops for people who turned it off.
