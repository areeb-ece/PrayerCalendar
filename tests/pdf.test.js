// Unit tests for js/pdf.js: `npm test`.
import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../js/core.js";
import { timetablePdf, timetableSheets, textWidth, PAPER } from "../js/pdf.js";

const latin1 = (bytes) => String.fromCharCode(...bytes);
function settings(patch = {}) {
  const s = C.defaultSettings();
  s.place = { name: "Oshawa, Canada", lat: 43.9, lon: -78.86, tz: "America/Toronto", elevation: 0 };
  s.range = { start: "2026-11-01", end: "2027-01-31" };
  return Object.assign(s, patch);
}
// Every text the PDF draws, with its position, size and face: [x, y, size, text, bold].
function texts(pdf) {
  const out = [];
  for (const m of pdf.matchAll(/BT \/F(\d) ([\d.]+) Tf [\d.]+ g ([\d.-]+) ([\d.-]+) Td \(((?:\\.|[^\\)])*)\) Tj ET/g)) {
    out.push([+m[3], +m[4], +m[2], m[5].replace(/\\(.)/g, "$1"), m[1] === "2"]);
  }
  return out;
}

test("a valid PDF: header, objects where the cross-reference table says, trailer", () => {
  const pdf = latin1(timetablePdf(settings()));
  assert.ok(pdf.startsWith("%PDF-1.4\n"));
  assert.ok(pdf.endsWith("%%EOF\n"));
  const xref = +/startxref\n(\d+)/.exec(pdf)[1];
  assert.ok(pdf.slice(xref).startsWith("xref\n"));
  const entries = pdf.slice(xref).split("\n").slice(3).filter((l) => / 00000 n $/.test(l));
  entries.forEach((e, i) => assert.ok(pdf.slice(+e.slice(0, 10)).startsWith(`${i + 1} 0 obj`), `object ${i + 1} is where xref says`));
  for (const m of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = m.index + m[0].length;
    assert.equal(pdf.slice(start + +m[1], start + +m[1] + 10), "\nendstream", "stream lengths are exact");
  }
});

test("one page a month by default, or months running on", () => {
  const count = (s, o) => +/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(latin1(timetablePdf(s, C.windows(s), o)))[1];
  const three = settings();
  assert.equal(count(three, { monthPages: true }), 3);
  const straddle = settings({ range: { start: "2026-11-25", end: "2026-12-05" } });
  assert.equal(count(straddle, { monthPages: true }), 2);
  assert.equal(count(straddle, { monthPages: false }), 1);
});

test("the times are the timetable's, in its columns and order", () => {
  const s = settings({ range: { start: "2026-11-06", end: "2026-11-06" }, asr: "both" });
  const w = C.windows(s);
  const t = texts(latin1(timetablePdf(s, w, { extras: { ishraq: true, third: true } })));
  // headings run over two lines, so they're read from the top down at each column's edge
  const row0 = Math.max(...t.filter((x) => x[3] === "Fri 6").map((x) => x[1]));
  const heads = t.filter(([, y, size]) => size < 9 && y > row0 && y < row0 + 60), edge = ([x, , size, str, bold]) => Math.round(x + textWidth(str, size, bold));
  const labels = [...new Set(heads.map(edge))].map((e) => heads.filter((h) => edge(h) === e).sort((a, b) => b[1] - a[1]).map((h) => h[3]).filter((l) => !/^[AP]M$/.test(l)).join(" "));
  for (const l of ["Fajr", "Sunrise", "Ishraq", "Dhuhr", "Asr (Mithl)", "Asr (Mithlain)", "Maghrib", "Isha", "Isha ends", "Last third"]) assert.ok(labels.includes(l), `has the ${l} column`);
  const cols = C.tableColumns(s, { ishraq: true, third: true }, w.days);
  const row = t.filter(([, y, , s2]) => y === row0 && /\d:\d\d/.test(s2)).map((x) => x[3]);
  // AM and PM are under the headings, where each starts
  const halves = heads.filter((h) => /^[AP]M$/.test(h[3]));
  const half = (e) => halves.filter((h) => edge(h) <= e).pop()[3];
  const edges = t.filter(([, y, , s2]) => y === row0 && /\d:\d\d/.test(s2)).map(edge);
  assert.deepEqual(row.map((x, i) => `${x} ${half(edges[i] + 1)}`), cols.map((c) => C.clock(C.columnTime(w.days[0], c, s), s.place.tz).replace(/\u202f/g, " ")));
  assert.ok(t.some((x) => x[3] === "Fri 6"), "date label");
  assert.ok(t.some((x) => x[3].includes("by the ISNA (North America) method, with Asr by Mithl and Mithlain")), "how the times were worked out");
});

test("everything fits the page, even with every column on A4", () => {
  const s = settings({ asr: "both" });
  const extras = Object.fromEntries(C.EXTRA_COLUMNS.map((x) => [x.key, true]));
  const pdf = latin1(timetablePdf(s, C.windows(s), { paper: "a4", hijri: true, extras }));
  for (const [x, y, size, str, bold] of texts(pdf)) {
    const w = textWidth(str, size, bold);
    assert.ok(x >= 35.9 && x + w <= PAPER.a4.width - 35.9, `"${str}" at ${x} runs off the page`);
    assert.ok(y > 0 && y < PAPER.a4.height);
  }
});

test("Hijri dates and the months they fall in", () => {
  const s = settings({ range: { start: "2027-02-01", end: "2027-02-28" } });
  const t = texts(latin1(timetablePdf(s, C.windows(s), { hijri: true })));
  assert.ok(t.some((x) => x[3] === "1 Ramadan"), "1 Ramadan 1448 is 8 February 2027");
  assert.ok(t.some((x) => x[3] === "Shaban \x96 Ramadan 1448"), "the month's heading names both Hijri months");
});

test("text is WinAnsi: accents kept, narrow spaces and unknown characters replaced", () => {
  const s = settings({ place: { name: "Malé (Maldives) \u4eac", lat: 4.18, lon: 73.51, tz: "Indian/Maldives", elevation: 0 }, range: { start: "2026-11-01", end: "2026-11-01" } });
  const pdf = latin1(timetablePdf(s));
  assert.ok(pdf.includes("(Mal\xe9 \\(Maldives\\) ?) Tj"));
  assert.ok(!/[^\x00-\xff]/.test(pdf));
  assert.ok(!pdf.includes("\u202f"));
  assert.equal(textWidth("0", 10), 5.56);
  assert.equal(textWidth("Date", 10, true), 21.67); // D 722 + a 556 + t 333 + e 556
});

test("high-latitude days are marked and explained", () => {
  const s = settings({ place: { name: "Oslo", lat: 59.91, lon: 10.75, tz: "Europe/Oslo", elevation: 0 }, range: { start: "2027-06-01", end: "2027-06-03" } });
  C.applyMethod(s, "mwl");
  const t = texts(latin1(timetablePdf(s)));
  assert.ok(t.filter((x) => x[3] === "*").length >= 6);
  assert.ok(t.some((x) => x[3].startsWith("* The sky never gets fully dark") && x[3].endsWith("so this is set by the twilight angle rule.")));
});

test("the PDF says what was changed by hand, with a minus sign a reader can show", () => {
  const s = settings();
  C.applyMethod(s, "isna");
  s.adjust.isha = -5;
  const line = texts(latin1(timetablePdf(s))).map((t) => t[3]).find((t) => t.startsWith("Changed by hand"));
  assert.equal(line, "Changed by hand: Isha \x965 min");
});

test("the preview is the PDF's own drawing, page for page", () => {
  const s = settings(), w = C.windows(s), o = { hijri: true, monthPages: true, extras: { third: true } };
  const pages = timetableSheets(s, w, o), pdf = latin1(timetablePdf(s, w, o));
  assert.equal(pages.length, 3);
  const drawn = texts(pdf).map((t) => t[3].replace(/\x92/g, "\u2019").replace(/\x96/g, "\u2013"));
  const shown = pages.flatMap((p) => [...p.matchAll(/<text[^>]*>([^<]*)</g)].map((m) => m[1].replace(/&amp;/g, "&")));
  assert.deepEqual(shown, drawn);
  assert.doesNotMatch(pages.join(""), /\sstyle=|NaN|undefined/);
});

test("every month has the same row height, on both papers", () => {
  const s = settings({ range: { start: "2027-02-01", end: "2027-03-31" } }); // the clock change adds a line to March alone
  for (const paper of ["letter", "a4"]) {
    const gaps = new Set();
    for (const p of timetableSheets(s, C.windows(s), { paper, monthPages: true })) {
      const ys = [...p.matchAll(/<text x="36" y="([\d.]+)"[^>]*>(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+</g)].map((m) => +m[1]);
      assert.ok(ys.length >= 28);
      ys.slice(1).forEach((y, i) => gaps.add(Math.round((y - ys[i]) * 10) / 10));
    }
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.11, `${paper}: ${[...gaps]}`);
  }
});

test("a column that repeats its neighbour is named in that heading instead", () => {
  const s = settings({ range: { start: "2027-01-01", end: "2027-01-31" } });
  const heads = (o) => texts(latin1(timetablePdf(s, C.windows(s), { extras: o }))).map((t) => t[3]);
  const merged = heads({ zawal: true, midnight: true });
  assert.ok(merged.includes("zawal") || merged.includes("Dhuhr, zawal"));
  assert.ok(!merged.includes("Zawal") && !merged.includes("Midnight"));
  s.ishaEnd = "fajr";
  assert.ok(heads({ midnight: true }).includes("Midnight"), "midnight is its own time when Isha ends at Fajr");
});

test("the page says how to read it, and marks the clock change", () => {
  const s = settings({ range: { start: "2027-03-01", end: "2027-03-31" } });
  const t = texts(latin1(timetablePdf(s))).map((x) => x[3]);
  assert.ok(t.includes("Each prayer stays open until the next time in its row."));
  assert.ok(t.includes("The dashed line is where clocks go forward 1 hour, on March 14."));
  s.asrEnd = "makrooh";
  assert.ok(texts(latin1(timetablePdf(s))).some((x) => /or until the time in its .ends. column/.test(x[3])), "true when Asr ends before Maghrib");
});
