// Unit tests for the day's view (js/core.js), its sentences (js/words.js) and its drawing
// (js/band.js): `npm test`.
import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../js/core.js";
import * as T from "../js/words.js";
import { band, ruler, stripes } from "../js/band.js";

const PLACES = {
  toronto: { name: "Toronto, Canada", lat: 43.65, lon: -79.38, tz: "America/Toronto", elevation: 0 },
  oslo: { name: "Oslo, Norway", lat: 59.91, lon: 10.75, tz: "Europe/Oslo", elevation: 0 },
  tromso: { name: "Tromsø, Norway", lat: 69.65, lon: 18.96, tz: "Europe/Oslo", elevation: 0 },
  sydney: { name: "Sydney, Australia", lat: -33.87, lon: 151.21, tz: "Australia/Sydney", elevation: 0 },
};
const settings = (place = "toronto", patch = {}) => Object.assign(C.defaultSettings(), { place: PLACES[place] }, patch);
const at = (s) => Date.parse(s);
const plain = (s) => s.replace(/\u00a0/g, " ");
const measure = (text, size) => text.length * size * 0.55;
const draw = (v, s, o = {}) => band(v, { W: 390, now: null, place: s.place, tz: s.place.tz, measure, ...o });
// Each name on the band: [left, right, baseline].
const named = (svg) => [...svg.matchAll(/<text class="[^"]*" x="([\d.]+)" y="([\d.]+)">([^<]+)</g)].map((m) => ({ x: +m[1], y: +m[2], text: m[3] }));

test("the day runs from Fajr to the next Fajr, and its windows come in order", () => {
  const s = settings(), v = C.dayView("2027-01-01", s);
  assert.equal(plain(T.time(v.from, s)), "6:25 AM");
  assert.deepEqual(v.windows.map((w) => `${w.title} ${plain(T.timeRange(w.start, w.end, s))}`), [
    "Fajr 6:25 to 7:51 AM", "Makrooh: sunrise 7:51 to 8:06 AM", "Makrooh: istiwa 12:16 to 12:21 PM", "Jumu'ah 12:21 to 2:33 PM",
    "Asr 2:33 to 4:51 PM", "Makrooh: sunset 4:36 to 4:51 PM", "Maghrib 4:51 to 6:18 PM", "Isha 6:18 to 11:38 PM"]);
});

test("switching an event off takes it from the file, not from the day", () => {
  const s = settings();
  s.events.asr.on = false;
  assert.ok(C.dayView("2027-01-01", s).windows.some((w) => w.key === "asr"));
  s.range = { start: "2027-01-01", end: "2027-01-01" };
  assert.ok(!C.events(s).some((e) => e.key === "asr"));
});

test("what's open now, and what's next", () => {
  const s = settings(), v = C.dayView("2027-01-01", s);
  const now = (t) => { const m = C.moment(v, at(`2027-01-01T${t}-05:00`)); return [m.prayer && m.prayer.key, m.makrooh && m.makrooh.key, m.next && m.next.key].map((x) => x || ""); };
  assert.deepEqual(now("06:40:00"), ["fajr", "", "dhuhr"]);
  assert.deepEqual(now("07:55:00"), ["", "sunrise", "dhuhr"]);
  assert.deepEqual(now("10:00:00"), ["", "", "dhuhr"]);
  assert.deepEqual(now("16:40:00"), ["asr", "sunset", "maghrib"]);
  assert.deepEqual(now("23:50:00"), ["", "", "fajr"]);
  const w = v.windows.find((x) => x.key === "asr");
  assert.equal(C.isClosing(w, w.start + 1000), false);
  assert.equal(C.isClosing(w, w.end - 60000), true);
});

test("after midnight it's still the night before, until Fajr", () => {
  const s = settings();
  assert.equal(C.prayerDay(s, at("2027-01-01T23:59:00-05:00")), "2027-01-01");
  assert.equal(C.prayerDay(s, at("2027-01-02T01:10:00-05:00")), "2027-01-01");
  assert.equal(C.prayerDay(s, at("2027-01-02T06:30:00-05:00")), "2027-01-02");
});

test("both Asr windows, and the ends a setting moves, get columns of their own", () => {
  const keys = (patch) => { const s = settings("toronto", { range: { start: "2027-01-01", end: "2027-01-05" }, ...patch }); return C.tableColumns(s, {}, C.windows(s).days).map((c) => c.key); };
  assert.deepEqual(keys({}), ["fajr", "sunrise", "dhuhr", "asr1", "maghrib", "isha", "ishaEnd"], "each time closes the one before it");
  assert.deepEqual(keys({ asrEnd: "makrooh" }), ["fajr", "sunrise", "dhuhr", "asr1", "asrEnd", "maghrib", "isha", "ishaEnd"]);
  assert.deepEqual(keys({ asr: "both", dhuhrEnd: "mithlain" }), ["fajr", "sunrise", "dhuhr", "asr1", "dhuhrEnd", "asr2", "maghrib", "isha", "ishaEnd"]);
});

test("moving dates start from today, and an older save is recognised by its length", () => {
  assert.deepEqual(C.presetRange("30", "2027-01-15"), { start: "2027-01-15", end: "2027-02-13" });
  assert.equal(C.presetOf({ start: "2026-12-20", end: "2027-01-18" }), "30");
  for (const k of C.MOVING) assert.equal(C.presetOf(C.presetRange(k, "2027-02-03")), k);
  assert.ok(!C.presetOf({ start: "2027-01-01", end: "2027-01-07" }));
  // a save from before presets had names keeps its dates and its answers
  const old = C.mergeSettings({ place: PLACES.toronto, range: { start: "2026-12-20", end: "2027-01-18" }, method: "mwl" });
  assert.deepEqual([old.range.start, old.range.end, old.setup.done], ["2026-12-20", "2027-01-18", true]);
});

test("the sky follows the sun's height, without a gap or an overlap", () => {
  for (const [place, date] of [["toronto", "2027-01-01"], ["oslo", "2027-06-21"], ["sydney", "2027-07-01"]]) {
    const s = settings(place), v = C.dayView(date, s), up = (t) => t >= v.t.sunrise && t < v.t.sunset;
    const runs = C.skyRuns(v.from, v.to, s.place, up);
    assert.equal(runs[0].start, v.from);
    assert.equal(runs[runs.length - 1].end, v.to);
    runs.forEach((r, i) => { assert.ok(r.end > r.start); if (i) { assert.equal(r.start, runs[i - 1].end); assert.notEqual(r.sky, runs[i - 1].sky); } });
    assert.ok(["day", "low"].includes(C.skyAt(v.t.zawal, s.place, true)));
  }
});

test("the clock change: on the day it happens, and how far it goes", () => {
  const s = settings(), d = C.dayView("2027-03-13", s);
  assert.deepEqual(C.clockChange(d.from, d.to, s.place.tz), { at: at("2027-03-14T07:00:00Z"), minutes: 60 });
  assert.deepEqual(["2027-03-13", "2027-03-14", "2027-11-07"].map((x) => C.clockShift(x, s)), [0, 60, -60]);
  assert.match(draw(d, s).svg, />Clocks forward</);
});

test("names on the band never overlap, and stay on the page", () => {
  for (const [place, date, patch] of [["toronto", "2027-01-01", {}], ["toronto", "2027-01-01", { asr: "both" }], ["oslo", "2027-06-15", {}], ["oslo", "2027-12-21", { asr: "both" }], ["toronto", "2027-03-13", { asr: "both" }]]) {
    const s = settings(place, patch), v = C.dayView(date, s);
    for (const W of [320, 390, 768, 1440]) {
      const size = W >= 960 ? 17 : W < 360 ? 11.5 : 13, all = named(draw(v, s, { W }).svg);
      assert.ok(all.length >= 5);
      for (const row of new Set(all.map((n) => n.y))) {
        const ns = all.filter((n) => n.y === row).sort((a, b) => a.x - b.x);
        ns.forEach((n, i) => {
          const half = measure(n.text, size) / 2;
          assert.ok(n.x - half >= 0 && n.x + half <= W, `${n.text} runs off at ${W}`);
          if (i) assert.ok(n.x - half >= ns[i - 1].x + measure(ns[i - 1].text, size) / 2, `${ns[i - 1].text} and ${n.text} touch at ${W}, ${place} ${date}`);
        });
      }
    }
  }
});

test("a makrooh block is never under 3 px, and its end stays true", () => {
  const s = settings("toronto", { mkZawal: 1 }), v = C.dayView("2027-01-01", s), W = 320, r = draw(v, s, { W });
  const mk = [...r.svg.matchAll(/class="mk" fill="[^"]+" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)].map((m) => [+m[1], +m[2]]);
  assert.equal(mk.length, 3);
  for (const [, w] of mk) assert.ok(w >= 3);
  const zawal = v.windows.find((w) => w.key === "zawal"), end = mk[1][0] + mk[1][1];
  assert.ok(Math.abs(r.at(end) - zawal.end) < ((v.to - v.from) / W) * 0.2, "it grows to the left");
});

test("the drawings use classes, never a style attribute, which the page's CSP blocks", () => {
  const s = settings(), v = C.dayView("2027-01-01", s), w = v.windows.find((x) => x.key === "asr"), now = at("2027-01-01T15:00:00-05:00");
  const svg = draw(v, s, { cast: w, now }).svg + ruler(w, v, { W: 390, now, s }).svg + draw(v, s, { cast: w, ghost: true }).svg;
  assert.doesNotMatch(svg, /\sstyle=/);
  assert.doesNotMatch(svg, /NaN|undefined/);
  assert.match(stripes(w, s.place), /^linear-gradient\(90deg, var\(--sky-day\) 0\.00% [\d.]+%, var\(--sky-low\) [\d.]+% 100\.00%\)$/);
});

test("the ruler: a label for makrooh until it begins", () => {
  const s = settings(), v = C.dayView("2027-01-01", s), w = v.windows.find((x) => x.key === "asr");
  const r = (now) => ruler(w, v, { W: 390, now, s });
  assert.match(plain(r(at("2027-01-01T15:00:00-05:00")).svg), /Makrooh from 4:36 PM/);
  assert.equal(r(at("2027-01-01T16:40:00-05:00")).label, false);
});

test("a window's sentence stays true when a setting moves its ends", () => {
  const say = (key, patch = {}, place = "toronto", date = "2027-01-02") => { const s = settings(place, patch); return T.about(C.dayView(date, s).windows.find((w) => w.key === key), s); };
  assert.equal(say("maghrib"), "From sunset to full dark.");
  assert.equal(say("maghrib", { ishaMode: "minutes", ishaMinutes: 90 }), "From sunset to Isha.");
  assert.equal(say("isha", { ishaEnd: "fajr" }), "From full dark to Fajr.");
  assert.equal(say("isha", { ishaMode: "minutes", ishaMinutes: 90 }), "From a set time after Maghrib to the middle of the night.");
  assert.equal(say("isha", {}, "oslo", "2027-06-15"), "From the end of Maghrib to the middle of the night.", "a rule isn't full dark");
  assert.match(say("asr", { asr: "hanafi" }), /twice the height.*\(Mithlain\) to sunset/);
  assert.equal(say("sunset", { asrEnd: "makrooh" }), "The last minutes before sunset, when prayer is disliked.");
});

test("dates and times in words", () => {
  const now = "2027-01-01", s = settings();
  assert.equal(T.rangeText("2027-01-01", "2027-01-30", now), "January 1 to 30");
  assert.equal(T.rangeText("2026-12-15", "2027-01-13", now), "December 15, 2026 to January 13, 2027");
  assert.equal(T.longDate("2027-01-01", now), "Friday, January 1");
  assert.equal(T.longDate("2028-01-01", now), "Saturday, January 1, 2028");
  assert.equal(plain(T.span(111 * 60000)), "1 h 51 min");
  assert.equal(plain(T.span(60 * 60000)), "1 h");
  assert.equal(plain(T.timeRange(at("2027-06-15T22:43:00-04:00"), at("2027-06-16T00:01:00-04:00"), s)), "10:43 PM to 12:01 AM");
  assert.equal(T.shortPlace("Near Oshawa, Canada"), "Near Oshawa");
  assert.equal(T.shortPlace("43.95° N, 78.90° W"), "43.95° N, 78.90° W");
});

test("AM and PM show where they start, or everywhere when the order is unusual", () => {
  const show = (place, date, patch = {}) => { const s = settings(place, { range: { start: date, end: date }, ...patch }), d = C.windows(s).days; const c = C.tableColumns(s, {}, d), h = T.halves(c, d, s); return c.map((x, i) => (h.show[i] ? h.main[i] : "")).join(); };
  assert.equal(show("toronto", "2027-01-01"), "AM,,PM,,,,");
  assert.equal(show("toronto", "2027-01-01", { ishaEnd: "fajr" }), "AM,,PM,,,,AM");
  assert.equal(show("toronto", "2027-01-01", { clock: "24" }), ",,,,,,");
  assert.equal(show("toronto", "2027-01-01", { place: { ...PLACES.toronto, tz: "Asia/Tokyo" } }).split(",").filter(Boolean).length, 7);
});

test("where the times come from, and what was moved", () => {
  const s = settings();
  assert.equal(C.source(s), "Worked out from the sun's position by the ISNA (North America) method, with Asr by Mithl. Your mosque's times may differ.");
  s.adjust.fajr = 5;
  assert.match(C.source(s, { changed: true }), /method, changed by hand, with Asr/);
});

test("no sunrise or sunset: no windows, and nothing thrown", () => {
  const s = settings("tromso"), v = C.dayView("2027-06-15", s);
  assert.ok(v.polar);
  assert.deepEqual(v.windows, []);
  assert.equal(C.prayerDay(s, at("2027-06-15T12:00:00+02:00")), "2027-06-15");
});

test("with cautious rounding the makrooh end of Asr is still hatched and named", () => {
  const s = settings("toronto", { rounding: "safe" }), v = C.dayView("2027-01-01", s), w = v.windows.find((x) => x.key === "asr");
  assert.ok(v.windows.find((x) => x.key === "sunset").end > w.end, "it ends a minute after Asr");
  const r = ruler(w, v, { W: 390, now: at("2027-01-01T15:00:00-05:00"), s });
  assert.match(plain(r.svg), /Makrooh from 4:36 PM/);
  assert.match(r.svg, /class="left-mk"/);
  assert.equal(C.makroohIn(v, w).end, w.end);
  assert.equal(C.makroohIn(v, v.windows.find((x) => x.key === "fajr")), null);
});
