/* End-to-end check in a real browser (needs Playwright: `npm i --no-save playwright@1.56.1`).
 * Serves the site at /prayercalendar/ as GitHub Pages does and drives it the way a
 * visitor would: a first visit, then the times, Setup, the calendar file and the printed
 * month, with settings saved by earlier versions, other places and other times of day.
 * Asserts no script errors, no Content Security Policy violations, no request for anything
 * but the site's own files (nothing from /design/ either), and no sideways scrolling.
 * Screenshots go to test-results/screenshots/. */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE_PATH = "/prayercalendar/";
const SHOTS = path.join(ROOT, "test-results", "screenshots");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".txt": "text/plain" };

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = url.startsWith(BASE_PATH) ? path.join(ROOT, url.slice(BASE_PATH.length) || "index.html") : null;
  if (file && file.endsWith(path.sep)) file += "index.html";
  if (!file || !file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const url = origin + BASE_PATH;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
fs.mkdirSync(SHOTS, { recursive: true });

const DESKTOP = { width: 1360, height: 900 }, PHONE = { width: 390, height: 844 }, NARROW = { width: 320, height: 640 };
const TORONTO = { name: "Toronto, Canada", lat: 43.65, lon: -79.38, tz: "America/Toronto", elevation: 0 };
const OSLO = { name: "Oslo, Norway", lat: 59.91, lon: 10.75, tz: "Europe/Oslo", elevation: 0 };
const DONE = { method: true, asr: true, done: true };
// Settings as this version saves them. Anything missing takes its default.
const saved = (o = {}) => ({ place: TORONTO, range: { start: "2027-01-01", end: "2027-01-30", preset: "30" }, setup: DONE, ...o });

// A page at a viewport. o: { settings, design (the shared entry), at (a fixed time), hash,
// and anything a browser context takes }
async function open(viewport, { settings, design, at, hash = "", ...extra } = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true, timezoneId: "America/Toronto", locale: "en-CA", colorScheme: "light", reducedMotion: "reduce", ...extra });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [], outside = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("request", (r) => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
  await page.addInitScript(({ settings, design }) => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
    if (sessionStorage.getItem("seeded")) return; // once: a reload keeps what the page saved
    sessionStorage.setItem("seeded", "1");
    if (settings) localStorage.setItem("prayercalendar.settings", JSON.stringify(settings));
    if (design) localStorage.setItem("design.settings", JSON.stringify(design));
  }, { settings, design });
  if (at) await page.clock.install({ time: new Date(at) });
  await page.goto(url + hash);
  await page.waitForSelector("body:not(.loading)");
  const level = async (name) => {
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(wide[0] <= wide[1] + 1, `${name} scrolls sideways: ${wide}`);
  };
  const done = async (name) => {
    await level(name);
    assert.deepEqual(errors, [], `${name}: script errors`);
    assert.deepEqual(await page.evaluate(() => window.__csp), [], `${name}: CSP violations`);
    assert.deepEqual(outside, [], `${name}: requests outside the site`);
    await context.close();
  };
  const text = (sel) => page.locator(sel).first().textContent();
  const settle = () => (at ? page.clock.runFor(700) : page.waitForTimeout(250));
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("prayercalendar.settings")));
  // radio buttons are drawn by their labels, so they're chosen by keyboard or label
  const choose = (name, value) => page.locator(`label:has(input[name="${name}"][value="${value}"])`).click();
  const question = async (k) => { if ((await page.getAttribute(`#q-${k}`, "aria-expanded")) !== "true") await page.click(`#q-${k}`); };
  const view = async (v) => { await page.click(`#nav a[href="#${v}"]`); await page.waitForSelector(`#view-${v}:not([hidden])`); };
  const shot = (name, o) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), ...o });
  return { context, page, done, level, text, settle, stored, choose, question, view, shot };
}
const rows = (page) => page.locator("#times tbody tr[data-date]");
const windowNames = (page) => page.$$eval("#windows .nm > span:not(.vh)", (n) => n.map((x) => x.textContent.replace("\u2019", "'")));

const checks = {
  // ── desktop: a first visit, then the whole flow ──
  async desktop() {
    const { page, done, text, settle, stored, choose, question, view, shot } = await open(DESKTOP);
    assert.ok(await page.isVisible("#view-first"), "asks for a place first");
    assert.ok(await page.isHidden("#nav"), "nothing to go to yet");
    assert.ok(await page.isHidden("#btnDownload"));
    await shot("desktop-first");

    await page.fill("#firstCity", "Oshawa, Canada");
    await page.press("#firstCity", "Enter");
    await page.waitForSelector("#pane-method:not([hidden])");
    // no method and no Asr is chosen for a new visitor, and the button says what it waits for
    assert.equal(await page.locator('input[name="method"]:checked').count(), 0);
    assert.ok(await page.isDisabled('[data-next="method"]'));
    assert.equal(await text('[data-next="method"]'), "Choose a method");
    assert.ok(await page.isDisabled("#q-asr"), "later questions wait");
    assert.equal(await page.locator("#view-setup .q:visible").count(), 4, "only the four questions");
    assert.ok(await page.isHidden("#nav"));
    await page.check('input[name="method"][value="isna"]');
    await page.click('[data-next="method"]');
    assert.equal(await text('[data-next="asr"]'), "Choose an Asr");
    await choose("asr", "shafii");
    await page.click('[data-next="asr"]');
    assert.ok(await page.isChecked('input[name="preset"][value="30"]'), "30 days by default");
    await page.click('[data-next="dates"]');
    await page.waitForSelector("#view-times:not([hidden])");
    assert.equal(await text("#daySub"), "Oshawa");
    assert.equal(await rows(page).count(), 30, "30 days by default");
    assert.ok((await page.locator("#cast .edge").count()) >= 5, "the day's windows on the band");
    const names = await windowNames(page);
    const noon = /Friday/.test(await text("#dayTitle")) ? "Jumu'ah" : "Dhuhr"; // today's, so it depends on the day
    for (const n of ["Fajr", "Makrooh: sunrise", "Makrooh: istiwa", noon, "Asr", "Makrooh: sunset", "Maghrib", "Isha"]) assert.ok(names.includes(n), `the day has ${n}`);
    await shot("desktop-oshawa");

    // a year, both Asr times, the gap and the last third switched on
    await view("setup");
    await question("dates");
    await choose("preset", "12");
    await question("asr");
    await choose("asr", "both");
    assert.ok(await page.isVisible("#bothOpts"));
    await view("file");
    assert.ok(await page.isVisible('[data-ev="asr1"]') && await page.isVisible('[data-ev="asr2"]') && (await page.locator('[data-ev="asr"]').count()) === 0);
    await page.check('[data-ev="gap"] [data-ev-on]');
    await page.check('[data-ev="third"] [data-ev-on]');
    await view("times");
    const heads = await page.$$eval("#times thead th", (t) => t.map((x) => x.firstChild.textContent));
    assert.deepEqual(heads, ["Date", "Fajr", "Sunrise", "Dhuhr", "Asr (Mithl)", "Asr (Mithlain)", "Maghrib", "Isha", "Isha ends"]);
    for (const n of ["Between Fajr and Dhuhr", "Asr (Mithl)", "Asr (Mithlain)", "Last third of the night"]) assert.ok((await windowNames(page)).includes(n), `the day has ${n}`);
    // one month at a time, every day of the year among them
    const months = await page.$$eval("#monthPick option", (o) => o.map((x) => x.value));
    let days = 0;
    for (const m of months) { await page.selectOption("#monthPick", m); days += await rows(page).count(); assert.ok((await rows(page).count()) <= 31); }
    assert.ok(days >= 365, `${days} days in 12 months`);

    // custom angles make the method Custom
    await view("setup");
    await question("method");
    await page.click("#angleDisc summary");
    await page.fill("#fajrAngle", "17");
    await settle();
    assert.ok(await page.isChecked('input[name="method"][value="custom"]'));
    await page.check('input[name="method"][value="mwl"]');
    assert.equal(await page.inputValue("#fajrAngle"), "18°");
    await page.click('[data-step="fajrAngle"] [data-by="1"]');
    assert.equal((await stored()).fajrAngle, 18.5, "plus moves it by half a degree");
    await page.check('input[name="method"][value="mwl"]');

    // a reminder, then the file itself
    await view("file");
    await page.selectOption('[data-ev="fajr"] [data-ev-alarm]', "10");
    assert.ok(await page.isEnabled("#btnDownload"));
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#btnDownload")]);
    const ics = fs.readFileSync(await dl.path(), "utf8");
    assert.match(dl.suggestedFilename(), /^prayer-times-oshawa-canada-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.ics$/);
    assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.includes("SUMMARY:Asr (Mithlain)") && ics.includes("TRIGGER:-PT10M"));
    assert.ok(ics.split("BEGIN:VEVENT").length - 1 > 365 * 10, "a year of events");
    await page.waitForSelector("#steps[open]"); // how to import it, once there's a file

    // the timetable as a PDF: paper, a page per month, extra columns
    await view("print");
    assert.ok(await page.isVisible("#sheets svg"), "the pages are previewed");
    await choose("pdfPaper", "a4");
    await page.check('[data-pdf-col="midnight"]');
    await page.check('[data-pdf-col="third"]');
    await page.check('[data-pdf-col="hijri"]');
    await shot("desktop-print");
    const sheets = await page.locator("#sheets svg").count();
    const [pdfDl] = await Promise.all([page.waitForEvent("download"), page.click("#btnPdf")]);
    const pdf = fs.readFileSync(await pdfDl.path()).toString("latin1");
    assert.match(pdfDl.suggestedFilename(), /^prayer-times-oshawa-canada-.*\.pdf$/);
    assert.ok(pdf.startsWith("%PDF-1.4") && pdf.includes("(Oshawa, Canada) Tj") && pdf.includes("(midnight) Tj"));
    assert.match(pdf, /\(\d+ [A-Z][a-z]+\.?[ A-Za-z]*\) Tj/, "Hijri dates");
    assert.ok(pdf.includes("/MediaBox [0 0 595.28 841.89]"), "A4");
    const pages = +/\/Count (\d+)/.exec(pdf)[1];
    assert.ok(pages >= 12, "a page a month for 12 months");
    assert.equal(sheets, pages, "the preview has the same pages");

    await view("file");
    await page.click("#textDisc summary");
    await page.waitForFunction(() => document.getElementById("viewIcs").textContent.includes("X-WR-CALNAME:Prayer times"));

    // a date range over a year is refused with a reason
    await view("setup");
    await question("dates");
    await page.fill("#dEnd", "2099-01-01");
    await settle();
    assert.match(await text("#rangeErr"), /up to a year: the last day can be [A-Z][a-z]+ \d+, \d{4} at the latest/);
    await view("file");
    assert.ok(await page.isDisabled("#btnDownload"));
    assert.match(await text("#fileWhy"), /up to a year/);
    await view("print");
    assert.ok(await page.isDisabled("#btnPdf"));
    await view("times");
    assert.ok(await page.isVisible("#windows .row"), "today still works");
    await page.click('#rangeBox [data-setup="dates"]');
    await page.waitForSelector("#pane-dates:not([hidden])");
    await choose("preset", "30");

    // settings are remembered
    await view("times");
    await page.reload();
    await page.waitForSelector("#view-times:not([hidden])");
    assert.equal(await text("#daySub"), "Oshawa");
    assert.equal((await stored()).asr, "both");
    await view("setup");
    await question("asr");
    assert.ok(await page.isChecked('input[name="asr"][value="both"]'));

    // coordinates pasted into one field, far north in summer: the high-latitude note
    await question("place");
    await page.click("#coordDisc summary");
    await page.fill("#lat", "59.91, 10.75");
    await page.press("#lat", "Tab");
    await settle();
    await page.selectOption("#tz", "Europe/Oslo");
    assert.equal(await page.inputValue("#lon"), "10.75");
    await question("dates");
    await page.fill("#dStart", "2027-06-01");
    await page.fill("#dEnd", "2027-06-30");
    await settle();
    await view("times");
    assert.match(await text("#tableNotes"), /never gets fully dark.*twilight angle rule/, "notes the high-latitude rule");
    assert.ok((await page.locator("#times td", { hasText: "set by a rule" }).count()) > 0, "marks the days");
    await shot("desktop-oslo");
    // the note leads to the rule itself
    await page.click('#tableNotes [data-focus="highLat"]');
    await page.waitForFunction(() => document.activeElement && document.activeElement.name === "highLat");

    // reset forgets the place, and a second press brings everything back
    await page.click("#btnReset");
    assert.equal((await stored()).place.lat, null, "reset forgets the place");
    assert.ok(await page.isHidden("#nav"));
    await done("desktop");
  },

  // ── places: nothing is guessed silently, and nothing carries over ──
  async places() {
    const { page, done, text, settle, stored, question, view } = await open(DESKTOP);
    const placeNow = async () => (await stored()).place.name;
    const pick = async (c, id = "#city") => { await page.fill(id, c); await page.press(id, "Enter"); await settle(); };
    // two cities called London: asked, not picked
    await pick("London", "#firstCity");
    assert.ok(await page.isVisible("#view-first"), "London alone picks nothing");
    assert.equal(await text("#firstCityMsg"), "Which one?");
    assert.deepEqual(await page.$$eval("#firstCityList li", (l) => l.map((x) => x.textContent)), ["London, Canada", "London, United Kingdom"]);
    await page.press("#firstCity", "ArrowDown");
    await page.press("#firstCity", "ArrowDown");
    await page.press("#firstCity", "Enter");
    await settle();
    assert.equal(await placeNow(), "London, United Kingdom", "chosen from the list by keyboard");
    await page.check('input[name="method"][value="mwl"]');
    await page.click('[data-next="method"]');
    await page.locator('label:has(input[name="asr"][value="shafii"])').click();
    await page.click('[data-next="asr"]');
    await page.click('[data-next="dates"]');
    await view("setup");
    await question("place");
    await page.fill("#city", "B");
    await page.press("#city", "Tab");
    await settle();
    assert.equal(await placeNow(), "London, United Kingdom", "one letter doesn't change the city");
    assert.equal(await page.inputValue("#city"), "London, United Kingdom");
    await pick("Atlantis");
    assert.equal(await text("#cityMsg"), "No listed city matches. Enter coordinates instead.");
    await pick("toronto");
    assert.equal(await placeNow(), "Toronto, Canada", "a name only one city has is enough");

    // elevation belongs to the place it was given for
    await page.click("#coordDisc summary");
    await pick("Denver, United States");
    await page.fill("#elev", "1600");
    await settle();
    assert.equal((await stored()).place.elevation, 1600);
    await page.fill("#elev", "99999");
    await page.press("#elev", "Tab");
    await settle();
    assert.equal(await text("#elevErr"), "Use 0 to 9000 metres. It\u2019s still 1600.");
    await pick("Toronto, Canada");
    assert.equal(await page.inputValue("#elev"), "0");
    assert.equal(await text("#elevErr"), "");

    // coordinates typed key by key, in another zone than the device's
    await page.fill("#lat", "");
    await page.locator("#lat").pressSequentially("51.5074, -0.1278");
    await page.press("#lat", "Tab");
    await page.press("#lon", "Tab");
    await settle();
    assert.deepEqual([await page.inputValue("#lat"), await page.inputValue("#lon"), await page.inputValue("#tz")], ["51.5074", "-0.1278", "Europe/London"]);
    // nowhere near a listed city: asks for the zone before showing any time
    await page.fill("#lat", "-51.69, -57.86");
    await page.press("#lat", "Enter");
    await settle();
    assert.ok(await page.isVisible("#tzAsk2"), "asks for the time zone");
    assert.equal(await page.inputValue("#tzAsk2"), "");
    await view("file");
    assert.ok(await page.isDisabled("#btnDownload"));
    assert.match(await text("#fileWhy"), /time zone/);
    await view("times");
    assert.ok(await page.isHidden("#hero"), "no times in a guessed zone");
    await page.reload();
    await page.waitForSelector("#tzAsk");
    assert.ok(await page.isVisible("#tzAsk"), "still asks after a reload");
    await page.selectOption("#tzAsk", "Atlantic/Stanley");
    await settle();
    assert.ok(await page.isVisible("#hero"));
    await view("file");
    assert.ok(await page.isEnabled("#btnDownload"));
    // a zone hours off the sun is pointed out, chosen or not
    await view("setup");
    await question("place");
    if (!(await page.isVisible("#tz"))) await page.click("#coordDisc summary");
    await page.selectOption("#tz", "Asia/Tokyo");
    await settle();
    await view("times");
    assert.match(await text("#zoneOffText"), /Asia\/Tokyo time doesn\u2019t fit this place/);
    await page.click("#zoneOff .lnk");
    await page.waitForSelector("#pane-place:not([hidden])");
    await page.selectOption("#tz", "Atlantic/Stanley");
    await view("times");
    assert.ok(await page.isHidden("#zoneOff"));
    // text it can't read says so, and never keeps half of the old place
    await view("setup");
    await question("place");
    const before = (await stored()).place;
    await page.fill("#lat", "43,9455");
    await page.press("#lat", "Enter");
    await settle();
    assert.match(await text("#coordErr"), /43\.9455, -78\.8968/);
    assert.equal(await page.getAttribute("#lat", "aria-invalid"), "true");
    assert.deepEqual((await stored()).place, before, "the old place is whole");

    // Reset can be undone
    await pick("Toronto, Canada");
    await view("file");
    await page.selectOption('[data-ev="fajr"] [data-ev-alarm]', "10");
    await view("setup");
    await page.click("#btnReset");
    assert.equal((await stored()).place.lat, null);
    assert.equal(await text("#btnReset"), "Undo the reset");
    await page.click("#btnReset");
    await settle();
    assert.equal(await placeNow(), "Toronto, Canada");
    await view("file");
    assert.equal(await page.inputValue('[data-ev="fajr"] [data-ev-alarm]'), "10");
    await page.reload();
    await settle();
    assert.equal(await placeNow(), "Toronto, Canada", "and saved again");

    // a number outside its limits
    await view("setup");
    await question("makrooh");
    await page.fill("#mkSunset", "500");
    await settle();
    assert.equal(await text("#e-mkSunset"), "Use 0 to 60 minutes.");
    assert.equal(await page.getAttribute("#mkSunset", "aria-invalid"), "true");
    assert.equal((await stored()).mkSunset, 15, "it isn't used");
    await page.press("#mkSunset", "Tab");
    await settle();
    assert.equal(await page.inputValue("#mkSunset"), "15\u00a0min", "and doesn't stay in the box as if it were");
    await page.fill("#mkSunset", "20");
    await settle();
    assert.equal((await stored()).mkSunset, 20);
    await view("file");
    assert.ok(await page.isEnabled("#btnDownload"));
    await view("times");
    assert.match(await text("#windows .row"), /AM/);
    await done("places");
  },

  // ── after midnight: the night before, until Fajr ──
  async midnight() {
    const { page, done, text, settle } = await open(DESKTOP, { at: "2027-01-01T23:58:00-05:00", settings: saved({ ishaEnd: "fajr" }) });
    await settle();
    assert.equal(await text("#dayTitle"), "Friday, January 1");
    assert.equal(await page.getAttribute('#times [aria-current="date"]', "data-date"), "2027-01-01");
    await page.clock.runFor(4 * 60 * 1000);
    assert.equal(await text("#dayTitle"), "Night of Friday, January 1", "Times stays on the night until Fajr");
    assert.equal(await page.getAttribute('#times [aria-current="date"]', "data-date"), "2027-01-02", "the boxed today moves on at midnight");
    assert.equal(await page.locator("#cast .now").count(), 1);
    assert.match(await text("#litText"), /Isha is open until/, "last night's Isha is shown while it's still open");
    assert.equal(await rows(page).count(), 30);
    assert.equal(await rows(page).first().getAttribute("data-date"), "2027-01-02", "the next 30 days start from today");
    await page.reload();
    await settle();
    assert.equal(await text("#dayTitle"), "Night of Friday, January 1");
    assert.match(await text("#litText"), /Isha is open until/, "and after a reload");
    await page.clock.runFor(6.5 * 3600 * 1000);
    assert.equal(await text("#dayTitle"), "Saturday, January 2", "the day moves on at Fajr");
    assert.match(await text("#litText"), /Fajr is open until/);
    await done("midnight");
  },

  // ── the light: now, a picked window, another day ──
  async light() {
    const { page, done, text, settle, shot } = await open(PHONE, { at: "2027-01-01T15:00:00-05:00", settings: saved() });
    await settle();
    assert.match(await text("#litText"), /Asr is open until4:51PM1\u00a0h 51\u00a0min left/);
    assert.match(await text("#ruler"), /Makrooh from 4:36\u00a0PM/);
    assert.equal(await page.getAttribute('[data-pick="asr"]', "aria-pressed"), "true");
    await shot("phone-times");
    await page.click('[data-pick="maghrib"]');
    assert.match(await text("#litText"), /Maghrib4:51 to 6:18PM1\u00a0h 27\u00a0min\. From sunset to full dark\./);
    await page.click("#btnNow");
    assert.match(await text("#litText"), /Asr is open until/);
    // another day keeps the window, without "now"
    assert.ok(await page.isHidden("#btnToday") && await page.isHidden("#dPrev"));
    await page.click("#dNext");
    assert.equal(await text("#dayTitle"), "Sat, January 2");
    assert.match(await text("#litText"), /^Asr2:34 to 4:52PM2\u00a0h 18\u00a0min$/);
    assert.equal(await page.locator("#cast .now").count(), 0);
    await page.click("#btnToday");
    assert.equal(await text("#dayTitle"), "Friday, January 1");
    // near closing, then nothing open
    await page.clock.setFixedTime(new Date("2027-01-01T16:45:30-05:00"));
    await page.reload();
    await settle();
    assert.ok(await page.locator("#lit.soon").count(), "the time left grows near closing");
    assert.match(await text("#litText"), /6\u00a0min left, then Maghrib\.Makrooh since 4:36\u00a0PM/);
    await page.clock.setFixedTime(new Date("2027-01-01T10:00:00-05:00"));
    await page.reload();
    await settle();
    assert.match(await text("#litText"), /No prayer is open\. Jumu\u2019ah opens at12:21PMIn 2\u00a0h 21\u00a0min/);
    assert.equal(await page.locator("#cast .to-come").count(), 1, "dashed: still to come");
    await done("light");
  },

  // ── the keyboard ──
  async keyboard() {
    const { page, done, text, settle } = await open(DESKTOP, { at: "2027-01-10T15:00:00-05:00", settings: saved({ range: { start: "2027-01-01", end: "2027-01-30", preset: "" } }) });
    await settle();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.className), "skip");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.id), "main");
    await page.keyboard.press("ArrowRight");
    assert.equal(await text("#dayTitle"), "Monday, January 11");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await text("#dayTitle"), "Sunday, January 10");
    assert.equal(await page.locator('#times tr[tabindex="0"]').count(), 1, "one Tab stop in the table");
    await page.focus('#times tr[tabindex="0"]');
    for (const [key, day] of [["ArrowDown", "Monday, January 11"], ["PageDown", "Monday, January 18"], ["End", "Saturday, January 30"], ["ArrowDown", "Saturday, January 30"], ["Home", "Friday, January 1"], ["ArrowUp", "Friday, January 1"]]) {
      await page.keyboard.press(key);
      assert.equal(await text("#dayTitle"), day, key);
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-selected")), "true", `${key} keeps the focus on the chosen day`);
    }
    // in a number field the arrows change the number
    await page.click('#nav a[href="#setup"]');
    await page.click("#q-makrooh");
    await page.focus("#mkSunrise");
    await page.keyboard.press("ArrowUp");
    assert.equal(await page.inputValue("#mkSunrise"), "16");
    assert.equal(await page.getAttribute("#mkSunrise", "aria-valuetext"), "16\u00a0min");
    await done("keyboard");
  },

  // ── settings saved by earlier versions ──
  async older() {
    const old = { place: { ...TORONTO }, range: { start: "2026-12-20", end: "2027-01-18" }, method: "mwl", fajrAngle: 18, ishaAngle: 17, asr: "hanafi", clock: "24", events: { dhuhr: { on: false, title: "Zuhr", alarm: "15" } }, pdf: { paper: "a4", monthPages: false, hijri: true, extras: { third: true } } };
    const { page, done, text, settle, stored, question, view, choose } = await open(DESKTOP, { at: "2027-01-01T15:30:00-05:00", settings: old });
    await settle();
    assert.ok(await page.isVisible("#view-times"), "no questions for someone who has answered them");
    assert.equal(await rows(page).count(), 30, "the saved dates");
    assert.match(await text("#rangeText"), /December 20, 2026 to January 18, 2027\. Show the next 30 days at each visit/);
    await page.click('#rangeBox [data-range="30"]');
    assert.equal(await rows(page).first().getAttribute("data-date"), "2027-01-01");
    assert.ok(await page.isHidden("#rangeBox"), "asked once");
    const now = await stored();
    assert.deepEqual([now.method, now.asr, now.clock, now.events.dhuhr.title, now.events.dhuhr.alarm, now.pdf.paper, now.pdf.monthPages, now.pdf.extras.third], ["mwl", "hanafi", "24", "Zuhr", "15", "a4", false, true]);
    // a renamed event has its name everywhere; switching it off affects only the file
    assert.ok((await page.$$eval("#times thead th", (t) => t.map((x) => x.firstChild.textContent))).includes("Zuhr"));
    await page.click("#dNext");
    assert.ok((await windowNames(page)).includes("Zuhr"));
    await view("file");
    assert.ok(!(await page.isChecked('[data-ev="dhuhr"] [data-ev-on]')));
    await page.click("#textDisc summary");
    await settle();
    assert.doesNotMatch(await text("#viewIcs"), /SUMMARY:(Zuhr|Jumu)/);
    await view("print");
    assert.match(await text("#sheets"), /Zuhr/);
    // dates that are over say so
    await view("setup");
    await question("dates");
    await page.fill("#dStart", "2026-11-01");
    await page.fill("#dEnd", "2026-11-30");
    await settle();
    await view("times");
    assert.equal(await text("#dayTitle"), "Friday, January 1", "opens on today all the same");
    assert.match(await text("#rangeText"), /ended on November 30, 2026/);
    await page.click('#rangeBox [data-range="30"]');
    assert.equal(await rows(page).first().getAttribute("data-date"), "2027-01-01");
    // the mosque's times find the method that gives them
    await view("setup");
    await question("method");
    await choose("method", "isna");
    await page.fill("#mineFajr", "6:08");
    await page.fill("#mineIsha", "6:28");
    assert.match(await text("#mineMsg"), /^Both fit Muslim World League/);
    await page.fill("#mineFajr", "3:00");
    assert.match(await text("#mineMsg"), /No method fits both/);
    await done("older");
  },

  // ── light and dark: the entry every site shares ──
  async scheme() {
    const theme = (page) => page.evaluate(() => [document.documentElement.dataset.theme, JSON.parse(localStorage.getItem("design.settings") || "null")]);
    {
      const { page, done } = await open(DESKTOP, { colorScheme: "dark" });
      assert.deepEqual(await theme(page), ["dark", null], "follows the system, and saves nothing by itself");
      await page.emulateMedia({ colorScheme: "light" });
      await page.waitForFunction(() => document.documentElement.dataset.theme === "light"); // and keeps following it
      await page.click("#scheme");
      assert.deepEqual(await theme(page), ["dark", { theme: "dark" }]);
      assert.equal(await page.getAttribute("#scheme", "aria-checked"), "true");
      await page.reload();
      assert.equal((await theme(page))[0], "dark", "the choice is kept");
      await done("scheme");
    }
    {
      const shared = { theme: "sepia", font: "serif", size: 2 };
      const { page, done } = await open(DESKTOP, { colorScheme: "dark", design: shared, settings: saved() });
      assert.deepEqual(await theme(page), ["light", shared], "an old light theme is light, and stays as it was");
      await page.click("#scheme");
      assert.deepEqual(await theme(page), ["dark", { ...shared, theme: "dark" }], "only the theme is written");
      await done("old theme");
    }
  },

  // ── phone: location from the browser ──
  async phone() {
    const { page, done, level, text, settle, shot, view } = await open(PHONE, { geolocation: { latitude: 43.9455, longitude: -78.8968 }, permissions: ["geolocation"], isMobile: true, hasTouch: true });
    await page.click("#view-first [data-locate]");
    await page.waitForSelector("#pane-method:not([hidden])");
    assert.equal(await text("#ans-place"), "Near Oshawa, Canada");
    await page.check('input[name="method"][value="isna"]');
    await page.click('[data-next="method"]');
    await page.click('label:has(input[name="asr"][value="shafii"])');
    await page.click('[data-next="asr"]');
    await page.click('[data-next="dates"]');
    await settle();
    assert.equal(await text("#daySub"), "Near Oshawa");
    await page.click("#dNext");
    await shot("phone", { fullPage: true });
    for (const v of ["file", "print", "setup"]) { await view(v); await level(`phone ${v}`); }
    await done("phone");
  },
  async refused() {
    const { page, done, text } = await open(PHONE, { permissions: [] });
    await page.click("#view-first [data-locate]");
    await page.waitForFunction(() => document.getElementById("firstCityMsg").textContent);
    assert.match(await text("#firstCityMsg"), /didn\u2019t share a location\. Pick a city or enter coordinates\./);
    await page.click("#toCoords");
    await page.waitForFunction(() => document.activeElement.id === "lat");
    await done("refused location");
  },

  // ── 320 px: every view and every question, with everything switched on ──
  async narrow() {
    const s = saved({ asr: "both", dhuhrEnd: "mithlain", asrEnd: "makrooh", hijri: true, place: OSLO, range: { start: "2027-05-20", end: "2027-06-18", preset: "" }, events: { dhuhr: { on: true, title: "Dhuhr at the Islamic centre downtown", alarm: "" } } });
    const { page, done, level, settle, view, shot } = await open(NARROW, { at: "2027-06-01T15:00:00+02:00", settings: s });
    await settle();
    await level("times at 320 px");
    await shot("narrow-times", { fullPage: true });
    for (const v of ["file", "print"]) { await view(v); await level(`${v} at 320 px`); }
    await view("setup");
    for (const k of ["place", "method", "asr", "dates", "night", "makrooh", "clock"]) {
      await page.click(`#q-${k}`);
      await page.$$eval(`#pane-${k} details`, (d) => d.forEach((x) => { x.open = true; }));
      await level(`${k} at 320 px`);
    }
    await done("narrow");
  },

  // ── the list of days: times never touch, whatever is switched on ──
  async table() {
    const june = { place: OSLO, range: { start: "2027-06-01", end: "2027-06-30", preset: "" } };
    const long = { events: { dhuhr: { on: true, title: "Zuhr congregation downtown", alarm: "" }, maghrib: { on: true, title: "Maghrib at Masjid Al-Istiqamah", alarm: "" } } };
    const both = { asr: "both", dhuhrEnd: "mithlain" };
    const cases = { plain: {}, today: { range: { start: "2027-01-20", end: "2027-01-31", preset: "" } }, hours24: { clock: "24" }, hijri: { hijri: true }, hijri24: { hijri: true, clock: "24" }, both: { ...both, hijri: true }, all: { ...both, hijri: true, clock: "24", asrEnd: "makrooh" }, oslo: june, oslo24: { ...june, clock: "24" }, osloBoth: { ...june, ...both, hijri: true }, long, longBoth: { ...long, ...both } };
    const bad = [];
    await Promise.all(Object.entries(cases).map(async ([name, patch]) => {
      const { page, done, settle } = await open(DESKTOP, { at: `2027-01-${name === "today" ? 20 : "01"}T15:00:00-05:00`, settings: saved(patch) });
      await page.evaluate(() => addEventListener("resize", () => { window.__width = innerWidth; }));
      for (const width of [1440, 1280, 1100, 1024, 960, 768, 390, 375, 360, 320, 1024, 1440]) { // narrower and wider, with the page open
        await page.setViewportSize({ width, height: 900 });
        // the page's clock is held, so its resize timer runs in settle(), once it has the event
        while ((await page.evaluate(() => window.__width)) !== width) await new Promise((r) => setTimeout(r, 10));
        await settle();
        const { gap, broken } = await page.evaluate(() => {
          const edge = (el) => { // of the text that shows
            const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), r = document.createRange();
            const list = [];
            while (walk.nextNode()) if (!walk.currentNode.parentElement.closest(".vh")) { r.selectNode(walk.currentNode); list.push(r.getBoundingClientRect()); }
            const box = el.querySelector(".tod"); // the box around today counts from its border
            return box ? [...list, box.getBoundingClientRect()] : list;
          };
          let gap = 99;
          for (const tr of document.querySelectorAll("#times tr[data-date]")) {
            const cells = [...tr.cells].map(edge);
            cells.slice(1).forEach((c, i) => c.forEach((b) => cells[i].forEach((a) => { if (a.bottom - b.top > 2 && b.bottom - a.top > 2) gap = Math.min(gap, b.left - a.right); })));
          }
          // a heading breaks only between words, unless the name is the person's own
          const own = ["Fajr", "Sunrise", "Dhuhr", "Maghrib", "Isha"];
          const broken = [...document.querySelectorAll("#times thead th")].filter((th) => own.includes(th.firstChild.textContent)).filter((th) => { const r = document.createRange(); r.selectNode(th.firstChild); return r.getClientRects().length > 1; }).map((th) => th.textContent);
          return { gap, broken };
        });
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (over > 1) bad.push(`${name} at ${width} px: scrolls sideways by ${over} px`);
        if (gap < 2) bad.push(`${name} at ${width} px: two times are ${gap.toFixed(1)} px apart`);
        if (broken.length) bad.push(`${name} at ${width} px: ${broken} breaks inside a word`);
      }
      await done(`table ${name}`);
    }));
    assert.deepEqual(bad, []);
  },
  async focus() {
    for (const [size, patch] of [[DESKTOP, {}], [PHONE, {}], [PHONE, { asr: "both", dhuhrEnd: "mithlain" }]]) {
      const { page, done, settle } = await open(size, { at: "2027-01-01T15:00:00-05:00", settings: saved(patch) });
      await settle();
      await page.focus('#times tr[tabindex="0"]');
      const keys = [...Array(29).fill("ArrowDown"), ...Array(29).fill("ArrowUp")];
      for (const [i, key] of keys.entries()) {
        await page.keyboard.press(key);
        const [top, head, bottom, foot] = await page.evaluate(() => {
          const on = document.activeElement, a = on.getBoundingClientRect(), sub = on.nextElementSibling, nav = document.getElementById("nav").getBoundingClientRect();
          return [a.top, document.querySelector("#times th").getBoundingClientRect().bottom, (sub && sub.matches(".sub") ? sub.getBoundingClientRect() : a).bottom, nav.top > 100 ? nav.top : innerHeight];
        });
        assert.ok(top >= head - 1 && bottom <= foot + 1, `press ${i + 1} at ${size.width} px: the chosen day is hidden (${[top, head, bottom, foot]})`);
      }
      const day = await page.evaluate(() => document.activeElement.dataset.date);
      await page.evaluate(() => addEventListener("resize", () => { window.__width = innerWidth; }));
      const width = size.width > 960 ? 900 : 1000; // over to the other layout
      await page.setViewportSize({ width, height: 900 });
      while ((await page.evaluate(() => window.__width)) !== width) await new Promise((r) => setTimeout(r, 10));
      await settle();
      assert.equal(await page.evaluate(() => document.activeElement.dataset.date), day, "the focus stays on its day");
      await done("focus");
    }
  },

  // ── the hard days: no sunrise, and the clock change ──
  async days() {
    const { page, done, text, settle, view } = await open(DESKTOP, { at: "2027-06-15T12:00:00+02:00", settings: saved({ place: { name: "Troms\u00f8, Norway", lat: 69.65, lon: 18.96, tz: "Europe/Oslo", elevation: 0 }, range: { start: "2027-06-15", end: "2027-07-14", preset: "30" } }) });
    await settle();
    assert.match(await text("#litText"), /No sunrise or sunset/);
    assert.ok((await page.locator("#times td", { hasText: "No sunrise or sunset" }).count()) >= 28);
    await view("file");
    assert.ok(await page.isDisabled("#btnDownload"), "nothing to put in a file");
    assert.equal(await text("#fileWhy"), "The sun doesn\u2019t rise or set on these dates, so there are no events.");
    await done("polar");
    const dst = await open(DESKTOP, { at: "2027-03-13T12:30:00-05:00", settings: saved({ range: { start: "2027-03-10", end: "2027-03-20", preset: "" } }) });
    await dst.settle();
    assert.equal(await dst.text("#times tr.brk"), "Clocks go forward 1 hour");
    assert.match(await dst.text("#cast"), /Clocks forward/);
    await dst.done("clock change");
  },
};

const only = process.argv.slice(2);
const results = await Promise.allSettled(Object.entries(checks).filter(([k]) => !only.length || only.includes(k)).map(async ([name, run]) => {
  try { await run(); } catch (e) { console.error(`\n${name}:`, e); throw e; }
}));
await browser.close();
server.close();
const failed = results.filter((r) => r.status === "rejected").length;
console.log(failed ? `${failed} of ${results.length} browser checks failed` : `browser check passed (${results.length} parts)`);
process.exit(failed ? 1 : 0);
