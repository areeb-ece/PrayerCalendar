/* Dates, times and sentences for the page and the printed month. No DOM here, so the unit
   tests run it in Node. */
import * as C from "./core.js";

const NB = "\u00a0";
const fmt = (d, o) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(C.parseDate(d));
const year = (d) => d.slice(0, 4);

export const typographic = (s) => String(s).replace(/'/g, "\u2019");
export const monthName = (d, now) => fmt(d, { month: "long" }) + (now && year(d) === year(now) ? "" : ` ${year(d)}`);
export const weekdayShort = (d) => fmt(d, { weekday: "short" });
export const dayNumber = (d) => +d.slice(8);
// "January 1", with the year when it isn't this one.
export const monthDay = (d, now) => fmt(d, { month: "long", day: "numeric" }) + (year(d) === year(now) ? "" : `, ${year(d)}`);
export const longDate = (d, now, short = false) => `${fmt(d, { weekday: short ? "short" : "long" })}, ${monthDay(d, now)}`;
// "January 1 to 30", "January 15 to February 13"
export function rangeText(start, end, now) {
  if (start === end) return monthDay(start, now);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${fmt(start, { month: "long", day: "numeric" })} to ${dayNumber(end)}${year(end) === year(now) ? "" : `, ${year(end)}`}`;
  return `${year(start) === year(end) ? fmt(start, { month: "long", day: "numeric" }) : monthDay(start, "")} to ${year(start) === year(end) ? monthDay(end, now) : monthDay(end, "")}`;
}
export function hijriText(d) {
  const h = C.hijri(d);
  return h ? `${h.day}${NB}${C.HIJRI_MONTHS[h.month - 1]}` : "";
}

// A place without its country: "Toronto", "Near Oshawa". Coordinates stay whole.
export const shortPlace = (name) => (/°/.test(name) ? name : name.split(",")[0]);

// "1 h 51 min"
export function span(ms) {
  const min = Math.max(0, Math.ceil(ms / 60000)), h = Math.floor(min / 60), m = min % 60;
  return [h ? `${h}${NB}h` : "", m || !h ? `${m}${NB}min` : ""].filter(Boolean).join(" ");
}

// "4:51 PM", joined by a no-break space.
export function time(t, s) {
  const { time: a, half } = C.clockParts(t, s.place.tz, s.clock !== "24");
  return half ? a + NB + half : a;
}
// "6:25 to 7:51 AM": AM or PM once, unless the two ends differ. stars mark either end.
export function timeRange(a, b, s, starA = "", starB = "") {
  const x = C.clockParts(a, s.place.tz, s.clock !== "24"), y = C.clockParts(b, s.place.tz, s.clock !== "24");
  return `${x.half && x.half !== y.half ? x.time + NB + x.half : x.time}${starA} to ${time(b, s)}${starB}`;
}

export function listOf(a) {
  return a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
}

export const RULES = { angle: "the twilight angle rule", seventh: "one-seventh of the night", middle: "the middle of the night" };
// Why a time has an asterisk. dark: on some of the days it does get fully dark, for too short a time.
export const ruleNote = (s, dark) => `The sky never gets fully dark${dark ? ", or not for long" : ""}, so this is set by ${RULES[s.highLat] || ""}.`;

// What a picked window is. The sentence follows the settings that move its ends.
export function about(w, s) {
  const night = { midnight: "the middle of the night", third: "the last third of the night", fajr: "Fajr" }[s.ishaEnd];
  const asrStart = (twice) => `From when a shadow has grown by ${twice ? "twice the" : "the"} height of the thing casting it (${twice ? "Mithlain" : "Mithl"})`;
  const asrEnd = s.asrEnd === "makrooh" ? "the sunset makrooh time" : "sunset";
  const maghrib = s.maghribMode === "angle" ? "From soon after sunset" : s.maghribMode === "minutes" && s.maghribMinutes ? `From ${s.maghribMinutes} minutes after sunset` : "From sunset";
  // a fixed wait after Maghrib, or a rule for bright nights, isn't full dark
  const dark = s.ishaMode === "angle" && !(w.key === "maghrib" ? w.endByRule : w.startByRule);
  switch (w.key) {
    case "fajr": return w.startByRule ? "Until sunrise." : "From first light to sunrise.";
    case "sunrise": return "Just after sunrise, when prayer is disliked.";
    case "zawal": return s.mkZawalMode === "dahwa" ? "From halfway between Fajr and sunset to Dhuhr, when prayer is disliked." : "Just before the sun\u2019s highest point, when prayer is disliked.";
    case "dhuhr": return w.info === "jumuah" ? "The Friday prayer." : `From ${s.dhuhrMinutes ? `${s.dhuhrMinutes} minutes` : "just"} after the sun\u2019s highest point to Asr${s.asr === "both" && s.dhuhrEnd === "mithlain" ? " at Mithlain" : ""}.`;
    case "asr": return `${asrStart(s.asr === "hanafi")} to ${asrEnd}.`;
    case "asr1": return `${asrStart(false)} to ${s.asrSplit ? "Mithlain" : asrEnd}.`;
    case "asr2": return `${asrStart(true)} to ${asrEnd}.`;
    case "sunset": return s.asrEnd === "makrooh" ? "The last minutes before sunset, when prayer is disliked." : "The last minutes of Asr, when prayer is disliked.";
    case "maghrib": return `${maghrib} to ${dark ? "full dark" : "Isha"}.`;
    case "isha": return `${dark ? "From full dark" : s.ishaMode === "minutes" ? "From a set time after Maghrib" : "From the end of Maghrib"} to ${night}.`;
    case "gap": return "No obligatory prayer falls in this time.";
    case "third": return "The part of the night before Fajr.";
  }
  return "";
}

// AM or PM under a heading only where it starts, and under every heading when the order is
// unusual. main: what most of a column's times are; a time that differs carries its own.
export function halves(cols, days, s) {
  const half = (t, c) => C.clockParts(C.columnTime(t, c, s), s.place.tz, s.clock !== "24").half;
  const main = cols.map((c) => {
    const n = { AM: 0, PM: 0 };
    for (const t of days) if (!t.polar && !isNaN(C.columnTime(t, c, s))) n[half(t, c)]++;
    return n.PM > n.AM ? "PM" : n.AM ? "AM" : "";
  });
  const seen = main.filter(Boolean), turns = seen.filter((h, i) => i && h !== seen[i - 1]).length;
  const usual = seen[0] === "AM" && turns <= 2; // AM, then PM, then past midnight
  return { main, show: main.map((h, i) => !!h && (!usual || h !== main.slice(0, i).filter(Boolean).pop())) };
}
