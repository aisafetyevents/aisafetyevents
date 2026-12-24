# Design principles

**The feeling:** calm and minimal. The page should be comfortable to use and quiet to look at, and the events should be the loudest thing on it.

## How to decide

1. **The calendar comes first.** Someone who opens the site sees events, not an introduction.
2. **Phone first.** Every change has to work on a screen 360 pixels wide. Nothing scrolls sideways.
3. **Controls look like controls.** The location used to be a line in the headline, and visitors did not see that it could be tapped (#27). Calm does not mean hidden.
4. **Few controls in view.** Location, Filters, Subscribe, and Calendar or List. Anything else goes inside one of those. Before adding a button, look for one to take away.
5. **Details on demand.** A row shows time, name, place and host. The rest appears when it is opened.
6. **In person and online are easy to tell apart.** A solid dot is in person where the visitor is looking, a hollow dot is online.
7. **Plain words.** Short labels, sentence case, no slogans and no filler. An empty or failed page says what happened and what to do.
8. **Every view is a link.** Location, filters and view are in the address, and each event and place has a page, so that people can share what they see.

## Details to keep

- Colors, spacing and type come from the variables and classes at the top of `public/index.html`. Use those before adding new ones. `public/page.css` has the same colors for the pages written on the server: change both together.
- One accent, blue. The only other colors are the green of a switch that is on and the colors of organizations, and no meaning depends on color alone.
- Light and dark both have to look finished.
- System fonts, no frameworks, no build step, and no scripts from other sites.
- Everything works with a keyboard and has a name a screen reader can say. Motion stops for people who turned it off.
