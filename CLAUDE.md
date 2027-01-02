# CLAUDE.md

Prayer Calendar, a static page served at https://areeb-ece.github.io/PrayerCalendar/ by
GitHub Pages (deploy from `main`, root). No build step, no dependencies: ES modules in
`js/`, tested with `node --test` and a Playwright check (see README.md).

- `js/core.js` holds everything that isn't the DOM (astronomy, windows, the day's view,
  timetable columns, .ics), `js/words.js` the dates and sentences, `js/band.js` the drawing
  of the day as SVG text and `js/pdf.js` the printed month, so the unit tests run them in
  Node. Keep it that way. The on-screen timetable and the PDF share
  `tableColumns`/`columnTime`, and the preview on Print is the PDF's own drawing.
- Don't change how times are worked out, the `.ics` format, file names, event IDs or the
  setting names in `prayercalendar.settings` without being asked.
- CSP has no `style-src-attr`: never write `style="…"` in markup; use classes, or
  `el.style.setProperty` from script.
- Don't add city coordinates you can't verify; the list is a convenience, coordinates and
  "Use my location" cover everywhere else.
- Nothing may leave the tab: no analytics, no fonts or scripts from elsewhere, and
  `connect-src 'none'` stays.
- Light and dark is the `theme` field of `design.settings`, the localStorage entry every
  site on areeb-ece.github.io shares. Write only `"light"` or `"dark"` to that field and
  leave the rest of the entry alone: other sites still read it. This site loads nothing
  from `/design/`.

## Design rules: cast light

The day is one band of sky from Fajr to the next Fajr. Windows stand up from it, and the one
that's open throws its light down the page with its closing time in it. The approved spec is
`design-briefs/proposals/prayer-calendar/` in `areeb-ece/design-overhaul`.

- Colours, type, main spaces and durations in `css/style.css` come from the tokens at its top.
  Add a colour there or not at all. `js/app.js` picks the list of days' type from `SIZES`, the
  largest that keeps its times apart.
- **Colour is information.** The sky colours show the sun's height and nothing else on the
  page is coloured. Neighbouring stripes are never the only way to tell two things apart.
- Sky, band and rows are square. Only fields, buttons and the focus ring have `--r` corners.
- Filled light is open now. Dashed lines on plain ground are still to come.
- Near closing, only the time left grows. No red, no blinking, no sound.
- Widths on the band are to scale. A makrooh block is never under 3 px, and grows to the
  left so its end stays true.
- Nothing loops and nothing moves on load. With reduced motion, changes are instant.
- Separate with space first, then tint. A rule means something: the one in the table marks a
  Friday.
- Commissioner is the only typeface. Tabular figures in tables only. A no-break space joins a
  time to its AM or PM.
- Main touch targets are at least 44 px high. Nothing scrolls sideways at 320 px.
- Say a fact once per screen. A heading cut from view stays as visually hidden text.
- Fix the control rather than explain it, and show things when they're needed.
- The printed month is black and grey Helvetica, one row height for every month.

## Display rules

No inferable bloat in the UI or in exports (image, SVG, PDF, print, text). Displayed
text is bloat if any of these apply:

1. **Inferable from the view:** it restates what the viewer can already see or count on
   the same screen or export (totals of visible cards, per-column counts, "7 to go" next
   to a list of those 7).
2. **Not about this view:** it describes data that isn't shown (whole-sheet totals on an
   export of the goal path). Any number that stays is computed from exactly what that
   view displays.
3. **Trivia:** it doesn't help the user decide or do anything (link, card or machine
   counts, layout mode, generation dates and timestamps).
4. **Raw internal format:** an internal code where a human label exists ("1-1" →
   "Year 1 Sem 1", "202701" → "Winter 2027").
5. **Duplicate:** the same fact twice on one view. Keep the one in the most useful place.

Test for every candidate: given what's still visible, would the user lose anything they
need if it were gone? If not, leave it out.

Keep: legends and keys, a status label that is the only non-colour cue for that status,
titles, and any fact the user needs that appears nowhere else on the view. Useful text
in the wrong place gets moved, not deleted.
