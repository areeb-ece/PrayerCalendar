# Prayer Calendar

See when each prayer opens and closes where you are, then add the times to your calendar (.ics) or print them (PDF).

**Live:** [areeb-ece.github.io/PrayerCalendar](https://areeb-ece.github.io/PrayerCalendar/)

## Table of Contents

- [About](#about)
- [Screenshots](#screenshots)
- [Features](#features)
- [Technologies](#technologies)
- [Setup](#setup)
- [Usage](#usage)
- [Project Status](#project-status)
- [Credits](#credits)
- [Author](#author)
- [License](#license)

## About

Prayer Calendar works out Islamic prayer times for a place you choose. It shows the day as one band of sky, with the prayer that's open now and when it closes, and exports the times as an `.ics` file for Google, Apple or Outlook Calendar, or as a printable month (PDF). I made it to see my prayer windows on my calendar, find when I can catch each obligatory prayer, and plan ahead on busy days when a window is narrow. It is a static page with no build step, no framework and no server: everything is worked out in your browser tab.

## Screenshots

![Prayer times for Toronto on January 1 at 3 PM: the day's prayer windows on a band of sky, with light falling from Asr, which is open until 4:51 PM](docs/images/screenshot.webp)

## Features

- **Times:** the prayer that's open now, when it closes and how long is left. Every window of the day is drawn to scale from Fajr to the next Fajr; pick one to see its length and what it is. Below are the days of your range, with the times that open and close each prayer.
- **Setup:** four questions on a first visit (where, method, Asr, dates). Every setting stays in one place after that.
- **Place:** pick from a built-in list of 135 cities, use your browser's location, or paste coordinates from a map. The time zone comes with the city, or from your device with "Use my location". For coordinates it comes from the nearest city in the list, or you're asked for it when none is close. It can always be changed. Optional elevation.
- **Dates:** any range up to a year, with quick picks for the next 30 days, 3 months, 12 months (these three start from today at each visit), the rest of the year and the next Ramadan (from the Umm al-Qura calendar).
- **Method:** ISNA, Muslim World League, Egyptian, Karachi, Umm al-Qura, Dubai, Qatar, Kuwait, Gulf, Singapore, Diyanet, UOIF, Russia, Tehran and Shia Ithna Ashari, or your own Fajr and Isha angles (or Isha a set number of minutes after Maghrib, with a separate Ramadan value). Maghrib at sunset, minutes after it, or at an angle. Each method shows its Fajr and Isha today where you are. Type your mosque's two times and the methods that give them are marked.
- **Asr:** Mithl (Shafi'i, Maliki, Hanbali), Mithlain (Hanafi), or **both at once**: two events, Asr (Mithl) and Asr (Mithlain), overlapping or split where the second begins, with Dhuhr ending at either.
- **Makrooh times:** sunrise (minutes after sunrise), istiwa (minutes before zawal, or from Dahwa Kubra, halfway between Fajr and sunset) and sunset (minutes before sunset).
- **The gaps:** an event for the time between Fajr and Dhuhr, which starts after the sunrise makrooh time and stops at istiwa when those are in the file, and one for the last third of the night.
- **Where windows end:** Asr at sunset or where the sunset makrooh time begins; Isha at midnight, the last third of the night or Fajr; the night measured from sunset to Fajr or to sunrise.
- **High latitudes:** where the sky never gets dark enough for the Fajr or Isha angle, the twilight angle rule, one-seventh of the night or the middle of the night places them, or they're left out. Times set by a rule are marked.
- **Adjustments:** minutes after zawal for Dhuhr, and ± minutes for each time to match a mosque's timetable.
- **The calendar file:** each prayer as an event, with the makrooh times and the gaps if you want them. Switch each event on or off, rename it, add a reminder; Dhuhr can be called Jumu'ah on Fridays; prayer events can last the whole window or a set number of minutes; nearest or cautious rounding; free or busy; the place name and the day's times in each event's notes if you want them.
- **The printed month:** black and grey on Letter or A4, a page per month or months running on, previewed on the page as it will print. Each page carries the first day's windows, the place and how the times were worked out. Fridays, clock changes and times set by a rule are marked. Add a Hijri date column and any of Ishraq, Istiwa, Zawal, the sunset makrooh time, midnight and the last third of the night.
- Light and dark, following your system until you choose. The choice is shared with [areeb-ece.github.io](https://areeb-ece.github.io/) and its other tools.
- Settings are saved in your browser.

### Privacy

- The page's Content Security Policy includes `connect-src 'none'`: it can't send anything over the network. The city list is part of the page.
- "Use my location" asks your browser, which asks you first. The coordinates stay in the tab, and in this browser's saved settings until you reset them.
- No analytics, no trackers, no fonts or scripts from anywhere else.

## Technologies

- JavaScript (ES modules), HTML, CSS
- No runtime dependencies, no lockfile, no build step
- Dev/test only: Playwright 1.56.1 (installed with `--no-save`, Chromium) for the browser check; Node's built-in test runner (`node --test`) for unit tests
- Node 22 (version used in CI, `.github/workflows/test.yml`); Python 3 for the local static server

### How it's put together

**How the times are worked out.** The sun's declination and the equation of time come from the standard low-precision solar formulas, evaluated for each local date at the place and refined three times at each time's own moment. Fajr and Isha are when the sun is the chosen angle below the horizon; sunrise and sunset at 0.833° (refraction and the sun's radius, plus a dip for elevation); zawal when the sun crosses the meridian; Asr when a shadow is one (Mithl) or two (Mithlain) times an object's length plus its noon shadow. Every time is a UTC instant, and the file stores UTC, so daylight saving needs no special handling.

The unit tests check the times against [adhan-js](https://github.com/batoulapps/adhan-js), a separate implementation, at five places across both hemispheres: every time agrees to within a minute.

**Project layout.**

```text
index.html                 the page: times, calendar file, print and setup
css/style.css              its tokens, components and layout
js/core.js                 the sun, the prayer times, the windows, the day's view, the timetable's columns and the .ics file (no DOM)
js/words.js                dates, times and sentences (no DOM)
js/band.js                 the day drawn to scale, as SVG text (no DOM)
js/pdf.js                  the printed month: a small PDF writer, the page layout and its preview (no DOM)
js/cities.js               the city list
js/app.js                  the page's controls and views
js/theme.js                light and dark
assets/fonts/              Commissioner (variable, Latin) and its OFL licence text
assets/icon.svg            icon
tests/                     core, band and pdf tests (node --test), browser-check.js (Playwright)
.github/workflows/test.yml CI
```

## Setup

### Prerequisites

- Node 22 (used in CI) for the tests
- Python 3, only for `npm run serve`
- Chromium via Playwright, only for the browser check

### Run it locally

There is no build step.

```bash
npm run serve                 # http://localhost:8080
```

Or use the live page: [areeb-ece.github.io/PrayerCalendar](https://areeb-ece.github.io/PrayerCalendar/).

### Tests

```bash
npm test                      # unit tests (node --test)
npm i --no-save playwright@1.56.1 && npx playwright install chromium
npm run test:browser          # end-to-end check
```

## Usage

No input file is needed. Open the page, then:

1. Pick a city (name, country, latitude, longitude and time zone are built in), use your location, or enter coordinates.
2. Choose a method and an Asr, then the dates.
3. Times shows today. Setup holds every other setting: makrooh times, where Isha ends, adjustments, clock and Hijri dates.
4. Download the `.ics` file from Calendar file, or the PDF from Print.

Check the times against your local mosque: methods and practice differ between communities, and this tool can't know which one yours follows.

## Project Status

**Complete**, and still updated when something should be added or changed. No new
features are planned for now.

## Credits

- The PDF uses the reader's built-in Helvetica, so no font is embedded; its widths are Helvetica's published metrics.
- [Commissioner](https://github.com/kosbarts/Commissioner) by Kostas Bartsokas, SIL Open Font License (`assets/fonts/OFL-commissioner.txt`)
- The calculation methods' angles are as their organisations publish them, in the form [adhan-js](https://github.com/batoulapps/adhan-js) and [PrayTimes.org](http://praytimes.org/) document them.

## Author

Made by areeb ([areeb-ece.github.io](https://areeb-ece.github.io), [GitHub](https://github.com/areeb-ece)).

## License

MIT. See [LICENSE](LICENSE).
