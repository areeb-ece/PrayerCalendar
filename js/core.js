/* PRAYER/CALENDAR core: the sun, the prayer times, the day's windows and the .ics file.
   No DOM here, so the unit tests (tests/core.test.js) run it in Node as it is.

   Times come from the sun's position (the standard low-precision solar formulas, good to
   well under a minute for this purpose), computed for each local calendar date at the
   place and returned as UTC instants. The calendar file stores UTC, so daylight saving
   and the place's time zone only matter when times are shown. */

const RAD = Math.PI / 180;
const sin = (d) => Math.sin(d * RAD);
const cos = (d) => Math.cos(d * RAD);
const tan = (d) => Math.tan(d * RAD);
const asin = (x) => Math.asin(x) / RAD;
const acos = (x) => Math.acos(x) / RAD;
const atan2 = (y, x) => Math.atan2(y, x) / RAD;
const acot = (x) => Math.atan(1 / x) / RAD;
const wrap = (a, b) => a - b * Math.floor(a / b);
const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;

// ── calculation methods ──────────────────────────────────────────────────────
// Twilight angles (degrees below the horizon) or minutes after Maghrib, as each
// organisation publishes them. maghrib: degrees below the horizon instead of sunset.
// night: how the night is halved for midnight ("fajr": sunset to Fajr, "sunrise":
// sunset to sunrise).
export const METHODS = {
  isna: { label: "ISNA (North America)", fajr: 15, isha: 15 },
  mwl: { label: "Muslim World League", fajr: 18, isha: 17 },
  egypt: { label: "Egyptian General Authority of Survey", fajr: 19.5, isha: 17.5 },
  karachi: { label: "University of Islamic Sciences, Karachi", fajr: 18, isha: 18 },
  makkah: { label: "Umm al-Qura, Makkah", fajr: 18.5, ishaMinutes: 90, ishaRamadan: 120 },
  dubai: { label: "Dubai", fajr: 18.2, isha: 18.2 },
  qatar: { label: "Qatar", fajr: 18, ishaMinutes: 90 },
  kuwait: { label: "Kuwait", fajr: 18, isha: 17.5 },
  gulf: { label: "Gulf region", fajr: 19.5, ishaMinutes: 90 },
  singapore: { label: "Singapore (MUIS)", fajr: 20, isha: 18 },
  turkey: { label: "Diyanet, Turkey", fajr: 18, isha: 17 },
  france: { label: "UOIF, France (12°)", fajr: 12, isha: 12 },
  russia: { label: "Spiritual Administration of Muslims of Russia", fajr: 16, isha: 15 },
  tehran: { label: "Institute of Geophysics, Tehran", fajr: 17.7, isha: 14, maghrib: 4.5, night: "fajr" },
  jafari: { label: "Shia Ithna Ashari (Leva Institute, Qum)", fajr: 16, isha: 14, maghrib: 4, night: "fajr" },
};

// Every event the file can hold, in the order of a day. kind: "prayer" windows round
// inwards (start later, end earlier) with safe rounding; "makrooh" windows round outwards.
export const EVENTS = [
  { key: "fajr", kind: "prayer", title: "Fajr", group: "Prayers" },
  { key: "sunrise", kind: "makrooh", title: "Makrooh: sunrise", group: "Makrooh times" },
  { key: "gap", kind: "gap", title: "Between Fajr and Dhuhr", group: "Between prayers" },
  { key: "zawal", kind: "makrooh", title: "Makrooh: istiwa", group: "Makrooh times" },
  { key: "dhuhr", kind: "prayer", title: "Dhuhr", group: "Prayers" },
  { key: "asr", kind: "prayer", title: "Asr", group: "Prayers" },
  { key: "asr1", kind: "prayer", title: "Asr (Mithl)", group: "Prayers" },
  { key: "asr2", kind: "prayer", title: "Asr (Mithlain)", group: "Prayers" },
  { key: "sunset", kind: "makrooh", title: "Makrooh: sunset", group: "Makrooh times" },
  { key: "maghrib", kind: "prayer", title: "Maghrib", group: "Prayers" },
  { key: "isha", kind: "prayer", title: "Isha", group: "Prayers" },
  { key: "third", kind: "gap", title: "Last third of the night", group: "Between prayers" },
];
export const EVENT = Object.fromEntries(EVENTS.map((e) => [e.key, e]));

export function defaultSettings() {
  const events = {};
  for (const e of EVENTS) events[e.key] = { on: e.kind === "prayer", title: e.title, alarm: "" };
  events.sunrise.on = events.zawal.on = events.sunset.on = true;
  return {
    place: { name: "", lat: null, lon: null, tz: "", elevation: 0 },
    // preset: "30", "90" and "12" start from today at every visit; "year" and "ramadan" only
    // name their dates; "ask" is an older save that may have been one of the moving ones
    range: { start: "", end: "", preset: "" },
    // a first visit answers four questions; older saves have answered them
    setup: { method: true, asr: true, done: true },
    method: "isna",
    fajrAngle: 15,
    ishaMode: "angle", // "angle" or "minutes" after Maghrib
    ishaAngle: 15,
    ishaMinutes: 90,
    ishaRamadan: 0, // minutes after Maghrib in Ramadan (0: same as the rest of the year)
    maghribMode: "sunset", // "sunset", "minutes" after sunset, or "angle"
    maghribMinutes: 0,
    maghribAngle: 4,
    asr: "shafii", // "shafii" (Mithl, one shadow), "hanafi" (Mithlain, two) or "both"
    asrSplit: false, // with both: Asr (Mithl) ends where Asr (Mithlain) begins
    dhuhrEnd: "mithl", // with both: where Dhuhr ends
    dhuhrMinutes: 0, // after zawal
    highLat: "angle", // "angle" (angle ÷ 60 of the night), "middle", "seventh" or "none"
    night: "fajr", // "fajr" (sunset to Fajr) or "sunrise" (sunset to sunrise)
    adjust: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
    mkSunrise: 15, // minutes after sunrise
    mkZawalMode: "minutes", // "minutes" before zawal, or "dahwa" (from the midpoint of Fajr and sunset)
    mkZawal: 5,
    mkSunset: 15, // minutes before sunset
    asrEnd: "sunset", // "sunset" or "makrooh" (where the sunset makrooh window begins)
    ishaEnd: "midnight", // "midnight", "third" (where the last third begins) or "fajr"
    length: "window", // "window" (the whole window) or "start" (a short event at the start)
    startMinutes: 15,
    rounding: "nearest", // "nearest" or "safe"
    jumuah: true,
    busy: false,
    withLocation: false,
    withTimes: false,
    calName: "Prayer times",
    clock: "12",
    hijri: false,
    // the PDF timetable: paper, a page per month, a Hijri column and optional extra times
    pdf: { paper: "letter", monthPages: true, hijri: false, extras: { ishraq: false, istiwa: false, zawal: false, mkSet: false, midnight: false, third: false } },
    events,
  };
}

// Fills in a saved or hand-edited object with defaults, keeping only values of the right type.
export function mergeSettings(saved) {
  const d = defaultSettings();
  const pick = (def, val) => {
    if (def === null) return typeof val === "number" && isFinite(val) ? val : null;
    if (def && typeof def === "object") {
      const o = {};
      for (const k of Object.keys(def)) o[k] = pick(def[k], val && typeof val === "object" ? val[k] : undefined);
      return o;
    }
    return typeof val === typeof def && (typeof val !== "number" || isFinite(val)) ? val : def;
  };
  const out = pick(d, saved);
  // place.lat/lon default to null, so they went through the number branch above
  return out;
}

// Applies a method's angles to the settings (the angles stay editable afterwards).
export function applyMethod(s, name) {
  const m = METHODS[name];
  s.method = name;
  if (!m) return s;
  s.fajrAngle = m.fajr;
  if (m.ishaMinutes) { s.ishaMode = "minutes"; s.ishaMinutes = m.ishaMinutes; }
  else { s.ishaMode = "angle"; s.ishaAngle = m.isha; }
  s.ishaRamadan = m.ishaRamadan || 0;
  if (m.maghrib) { s.maghribMode = "angle"; s.maghribAngle = m.maghrib; }
  else if (s.maghribMode === "angle") s.maghribMode = "sunset";
  s.night = m.night || "fajr";
  return s;
}

// The method whose numbers the settings match, or "custom".
export function matchMethod(s) {
  for (const [k, m] of Object.entries(METHODS)) {
    if (m.fajr !== s.fajrAngle) continue;
    if (m.ishaMinutes ? s.ishaMode !== "minutes" || s.ishaMinutes !== m.ishaMinutes || (m.ishaRamadan || 0) !== s.ishaRamadan : s.ishaMode !== "angle" || s.ishaAngle !== m.isha) continue;
    if (m.maghrib ? s.maghribMode !== "angle" || s.maghribAngle !== m.maghrib : s.maghribMode === "angle") continue;
    if (s.method === k || s.method === "custom" || !METHODS[s.method]) return k;
  }
  return "custom";
}

// ── coordinates ──────────────────────────────────────────────────────────────
// Reads typed or pasted coordinates: "43.9455, -78.8968", "43.9455° N, 78.8968° W" or
// degrees, minutes and seconds. Returns { lat, lon } for a pair, { value } for one number,
// null for nothing, and { error: true } for anything that could be misread.
export function parseCoords(text) {
  const t = String(text).replace(/[\u2212\u2013]/g, "-").replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201c\u201d\u2033]|''/g, '"').replace(/[()[\]]/g, " ").toUpperCase().trim();
  if (!t) return null;
  const bad = { error: true };
  if (/^-?\d+,\d+$/.test(t)) return bad; // "43,94": a decimal comma or a pair
  const one = `([NSEW]\\s*)?(-?\\d+(?:\\.\\d+)?)\\s*[°º]?\\s*(?:(\\d+(?:\\.\\d+)?)\\s*'\\s*(?:(\\d+(?:\\.\\d+)?)\\s*"\\s*)?)?([NSEW])?`;
  const m = new RegExp(`^${one}(?:(?:\\s*[,;]\\s*|\\s+|(?<=[NSEW]))${one})?$`).exec(t);
  if (!m) return bad;
  const read = (i) => {
    const before = (m[i] || "").trim(), side = before || m[i + 4] || "";
    if (before && m[i + 4]) return null;
    const v = Math.abs(+m[i + 1]) + (+m[i + 2] || 0) / 60 + (+m[i + 3] || 0) / 3600;
    const minus = m[i + 1].startsWith("-");
    if ((minus && side) || +m[i + 2] >= 60 || +m[i + 3] >= 60) return null; // "-43 S" says it twice
    return { v: +(minus || side === "S" || side === "W" ? -v : v).toFixed(6), axis: !side ? "" : side === "N" || side === "S" ? "lat" : "lon" };
  };
  const a = read(1);
  if (!a) return bad;
  if (m[7] === undefined) return Math.abs(a.v) > (a.axis === "lat" ? 90 : 180) ? bad : { value: a.v };
  const b = read(6);
  if (!b || (a.axis && a.axis === b.axis)) return bad;
  const [lat, lon] = a.axis === "lon" || b.axis === "lat" ? [b.v, a.v] : [a.v, b.v];
  return Math.abs(lat) > 90 || Math.abs(lon) > 180 ? bad : { lat, lon };
}

// Kilometres between two places.
export function distance(lat1, lon1, lat2, lon2) {
  return 6371 * Math.acos(Math.min(1, sin(lat1) * sin(lat2) + cos(lat1) * cos(lat2) * cos(lon1 - lon2)));
}

// ── dates ────────────────────────────────────────────────────────────────────
// Dates are "YYYY-MM-DD" strings for a calendar day at the place.
export function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return isoDate(t) === s ? t : null;
}
export const isoDate = (t) => new Date(t).toISOString().slice(0, 10);
export const addDays = (s, n) => isoDate(parseDate(s) + n * DAY);
export function addYears(s, n) {
  const [y, m, d] = s.split("-").map(Number);
  const t = Date.UTC(y + n, m - 1, d);
  // 29 February plus a year is 28 February, not 1 March
  return new Date(t).getUTCDate() === d ? isoDate(t) : isoDate(Date.UTC(y + n, m, 0));
}
export const weekday = (s) => new Date(parseDate(s)).getUTCDay();

// How far a zone's clock is ahead of UTC at an instant, in milliseconds.
const offsetFmt = {};
export function zoneOffset(t, tz) {
  const f = offsetFmt[tz] || (offsetFmt[tz] = new Intl.DateTimeFormat("en-US", { timeZone: tz || undefined, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }));
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}
// Hours the zone's clock runs ahead of the sun at a place on a day, ignoring whole days.
// Real zones stay within about an hour behind and three and a half ahead.
export function clockLead(date, lon, tz) {
  const h = zoneOffset(parseDate(date) + 12 * HOUR, tz) / HOUR - lon / 15;
  return h - 24 * Math.round(h / 24);
}

// Today's date at a time zone.
export function todayAt(tz, now = Date.now()) {
  try {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
    const g = (t) => p.find((x) => x.type === t).value;
    return `${g("year")}-${g("month")}-${g("day")}`;
  } catch (e) {
    return isoDate(now);
  }
}

// The Umm al-Qura Hijri date of a day, or null where the browser lacks the calendar.
let hijriFmt;
export function hijri(s) {
  if (hijriFmt === undefined) {
    try {
      hijriFmt = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { timeZone: "UTC", day: "numeric", month: "numeric", year: "numeric" });
      if (hijriFmt.resolvedOptions().calendar !== "islamic-umalqura") hijriFmt = null;
    } catch (e) { hijriFmt = null; }
  }
  if (!hijriFmt) return null;
  const p = hijriFmt.formatToParts(parseDate(s) + 12 * HOUR);
  const g = (t) => +(p.find((x) => x.type === t) || {}).value;
  return { day: g("day"), month: g("month"), year: parseInt((p.find((x) => x.type === "relatedYear" || x.type === "year") || {}).value, 10) };
}
export const HIJRI_SHORT = ["Muh.", "Saf.", "Rab. I", "Rab. II", "Jum. I", "Jum. II", "Raj.", "Sha.", "Ram.", "Shaw.", "Dhu Q.", "Dhu H."];
export const HIJRI_MONTHS = ["Muharram", "Safar", "Rabi al-Awwal", "Rabi al-Thani", "Jumada al-Ula", "Jumada al-Akhirah", "Rajab", "Shaban", "Ramadan", "Shawwal", "Dhu al-Qadah", "Dhu al-Hijjah"];

// The first and last day of the next Ramadan from a date (today's, if it's Ramadan now).
export function nextRamadan(from) {
  if (!hijri(from)) return null;
  let d = from;
  for (let i = 0; i < 400 && hijri(d).month !== 9; i++) d = addDays(d, 1);
  if (hijri(d).month !== 9) return null;
  let start = d;
  while (hijri(addDays(start, -1)).month === 9) start = addDays(start, -1);
  let end = d;
  while (hijri(addDays(end, 1)).month === 9) end = addDays(end, 1);
  return { start: start < from ? from : start, end };
}

// ── the sun ──────────────────────────────────────────────────────────────────
function julian(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + b - 1524.5;
}
// Declination (degrees) and the equation of time (hours) at a Julian date.
export function sun(jd) {
  const n = jd - 2451545;
  const g = wrap(357.529 + 0.98560028 * n, 360);
  const q = wrap(280.459 + 0.98564736 * n, 360);
  const l = wrap(q + 1.915 * sin(g) + 0.02 * sin(2 * g), 360);
  const e = 23.439 - 0.00000036 * n;
  const ra = wrap(atan2(cos(e) * sin(l), cos(l)) / 15, 24);
  let eqt = q / 15 - ra;
  eqt -= 24 * Math.round(eqt / 24);
  return { decl: asin(sin(e) * sin(l)), eqt };
}

// The raw times of one day at a place, as UTC milliseconds (NaN where the sun never
// reaches the angle), before any minute adjustments.
export function sunTimes(date, lat, lon, elevation, s) {
  const [y, mo, d] = date.split("-").map(Number);
  const jd0 = julian(y, mo, d) - lon / 360; // local mean midnight
  const at = (h) => sun(jd0 + h / 24);
  const noon = (h) => 12 - at(h).eqt;
  // hours from local mean midnight at which the sun is `angle` degrees below the horizon
  const angle = (deg, h, morning) => {
    const { decl } = at(h);
    const x = (-sin(deg) - sin(decl) * sin(lat)) / (cos(decl) * cos(lat));
    if (x < -1 || x > 1) return NaN;
    const t = acos(x) / 15;
    return noon(h) + (morning ? -t : t);
  };
  const asr = (factor, h) => angle(-acot(factor + tan(Math.abs(lat - at(h).decl))), h, false);
  const horizon = 0.833 + 0.0347 * Math.sqrt(Math.max(0, elevation || 0));

  const t = { fajr: 5, sunrise: 6, zawal: 12, asr1: 13, asr2: 14, sunset: 18, maghrib: 18, isha: 19 };
  const calc = {
    fajr: (h) => angle(s.fajrAngle, h, true),
    sunrise: (h) => angle(horizon, h, true),
    zawal: (h) => noon(h),
    asr1: (h) => asr(1, h),
    asr2: (h) => asr(2, h),
    sunset: (h) => angle(horizon, h, false),
    maghrib: (h) => (s.maghribMode === "angle" ? angle(s.maghribAngle, h, false) : NaN),
    isha: (h) => (s.ishaMode === "angle" ? angle(s.ishaAngle, h, false) : NaN),
  };
  let out = {};
  // Each pass evaluates the sun at the previous pass's times; three settle to the second.
  for (let i = 0; i < 3; i++) {
    out = {};
    for (const k in calc) {
      out[k] = calc[k](t[k]);
      if (!isNaN(out[k])) t[k] = out[k];
    }
  }
  const utc = Date.UTC(y, mo - 1, d) - (lon / 15) * HOUR;
  const ms = {};
  for (const k in out) ms[k] = isNaN(out[k]) ? NaN : utc + out[k] * HOUR;
  return ms;
}

// The day's times with the method's rules, high-latitude fallback and adjustments.
// Returns UTC milliseconds and which times came from the high-latitude rule.
export function dayTimes(date, s) {
  const { lat, elevation } = s.place;
  // Samoa and the Line Islands lie east of the date line but keep the date west of it: count
  // their longitude the long way round, so the day is the one on the place's own calendar.
  const lon = s.place.lon + 360 * Math.round((zoneOffset(parseDate(date) + 12 * HOUR, s.place.tz) / HOUR - s.place.lon / 15) / 24);
  const r = sunTimes(date, lat, lon, elevation, s);
  const adjusted = { fajr: false, isha: false, dark: !isNaN(r.fajr) && !(s.ishaMode === "angle" && isNaN(r.isha)) };
  if (isNaN(r.sunrise) || isNaN(r.sunset)) return { date, polar: true, adjusted };

  if (s.maghribMode === "sunset") r.maghrib = r.sunset;
  else if (s.maghribMode === "minutes") r.maghrib = r.sunset + s.maghribMinutes * MIN;
  else if (isNaN(r.maghrib)) r.maghrib = r.sunset;
  if (s.ishaMode === "minutes") {
    const ramadan = s.ishaRamadan > 0 && (hijri(date) || {}).month === 9;
    r.isha = r.maghrib + (ramadan ? s.ishaRamadan : s.ishaMinutes) * MIN;
  }

  // Where twilight is long or never ends, Fajr and Isha come from a share of the night.
  const night = r.sunrise + DAY - r.sunset;
  const share = (deg) => (s.highLat === "middle" ? night / 2 : s.highLat === "seventh" ? night / 7 : (deg / 60) * night);
  if (s.highLat !== "none") {
    const pf = share(s.fajrAngle);
    if (isNaN(r.fajr) || r.sunrise - r.fajr > pf) { r.fajr = r.sunrise - pf; adjusted.fajr = true; }
    if (s.ishaMode === "angle") {
      const pi = share(s.ishaAngle);
      if (isNaN(r.isha) || r.isha - r.sunset > pi) { r.isha = r.sunset + pi; adjusted.isha = true; }
    }
  }

  const a = s.adjust;
  const t = {
    date,
    fajr: r.fajr + a.fajr * MIN,
    sunrise: r.sunrise + a.sunrise * MIN,
    zawal: r.zawal,
    dhuhr: r.zawal + (s.dhuhrMinutes + a.dhuhr) * MIN,
    asr1: r.asr1 + a.asr * MIN,
    asr2: r.asr2 + a.asr * MIN,
    sunset: r.sunset,
    maghrib: r.maghrib + a.maghrib * MIN,
    isha: r.isha + a.isha * MIN,
    adjusted,
  };
  return t;
}

// ── the day's windows ────────────────────────────────────────────────────────
const roundTo = (t, how) => (isNaN(t) ? NaN : Math[how](t / MIN) * MIN);

// Every window of every day in the range, before the include switches.
// Each: { key, date, start, end, info } with start/end in UTC ms, rounded to the minute.
export function windows(s) {
  const out = [];
  const notes = { adjustedFajr: [], adjustedIsha: [], polar: [], missing: [], empty: [], openMaghrib: [], lastNight: [] };
  const start = s.range.start, end = s.range.end;
  if (!parseDate(start) || !parseDate(end) || end < start) return { windows: out, days: [], notes };
  const days = [];
  let next = dayTimes(start, s);
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const t = next;
    next = dayTimes(addDays(d, 1), s);
    if (t.polar) { notes.polar.push(d); days.push(t); continue; }
    if (t.adjusted.fajr) notes.adjustedFajr.push(d);
    if (t.adjusted.isha) notes.adjustedIsha.push(d);
    // the night after this day: sunset to the next Fajr or sunrise
    const nightEnd = s.night === "sunrise" ? next.sunrise : next.fajr;
    const nightLen = nightEnd - t.sunset;
    t.midnight = t.sunset + nightLen / 2;
    t.third = t.sunset + (nightLen * 2) / 3;
    t.nextFajr = next.fajr;
    days.push(t);
    // the sun doesn't set (or rise) tomorrow, so this night has no end to measure to
    if (next.polar) notes.lastNight.push(d);

    const safe = s.rounding === "safe";
    const put = (key, a, b, info) => {
      const kind = EVENT[key].kind;
      // safe rounding: prayer windows shrink to whole minutes, makrooh windows grow
      const st = roundTo(a, !safe ? "round" : kind === "makrooh" ? "floor" : "ceil");
      const en = roundTo(b, !safe ? "round" : kind === "makrooh" ? "ceil" : "floor");
      if (isNaN(st) || isNaN(en)) { if (!next.polar) notes.missing.push(d + " " + key); return; }
      // a window that closes before it opens (Isha past midnight far north, say) is noted, not drawn
      if (en <= st) { if (kind === "prayer") notes.empty.push(d + " " + key); return; }
      out.push({ key, date: d, start: st, end: en, info: info || null });
      t[key + "End"] = b; // for the timetable's "ends" columns
    };

    const mkRise = t.sunrise + s.mkSunrise * MIN;
    const mkZawal = s.mkZawalMode === "dahwa" ? (t.fajr + t.sunset) / 2 : t.zawal - s.mkZawal * MIN;
    // kept on the day for the timetable's optional columns
    t.ishraq = mkRise;
    t.istiwa = mkZawal;
    const zawalEnd = Math.max(t.zawal, t.dhuhr);
    const mkSet = t.sunset - s.mkSunset * MIN;
    t.mkSet = mkSet;
    const on = (k) => s.events[k] && s.events[k].on;

    put("fajr", t.fajr, t.sunrise);
    if (s.mkSunrise > 0) put("sunrise", t.sunrise, mkRise);
    // The gap starts where the sunrise window ends and stops where istiwa begins, when
    // those windows are in the file; otherwise it runs from sunrise to Dhuhr.
    put("gap", on("sunrise") && s.mkSunrise > 0 ? mkRise : t.sunrise, on("zawal") ? Math.min(mkZawal, t.dhuhr) : t.dhuhr);
    put("zawal", mkZawal, zawalEnd);

    const asrEnd = s.asrEnd === "makrooh" ? mkSet : t.sunset;
    const friday = s.jumuah && weekday(d) === 5;
    if (s.asr === "both") {
      put("dhuhr", t.dhuhr, s.dhuhrEnd === "mithlain" ? t.asr2 : t.asr1, friday ? "jumuah" : null);
      put("asr1", t.asr1, s.asrSplit ? t.asr2 : asrEnd);
      put("asr2", t.asr2, asrEnd);
    } else {
      const asr = s.asr === "hanafi" ? t.asr2 : t.asr1;
      put("dhuhr", t.dhuhr, asr, friday ? "jumuah" : null);
      put("asr", asr, asrEnd);
    }
    if (s.mkSunset > 0) put("sunset", mkSet, t.sunset);
    // Isha has no start where twilight never ends and no rule fills it in. Maghrib still began
    // at sunset: it's kept, ending at the middle of the night, and noted.
    let maghribEnd = t.isha;
    if (isNaN(maghribEnd)) {
      maghribEnd = (t.sunset + (next.polar ? t.sunrise + DAY : next.sunrise)) / 2;
      notes.openMaghrib.push(d);
    }
    put("maghrib", t.maghrib, maghribEnd);
    put("isha", t.isha, s.ishaEnd === "fajr" ? t.nextFajr : s.ishaEnd === "third" ? t.third : t.midnight);
    put("third", t.third, t.nextFajr);
  }
  return { windows: out, days, notes };
}

// An event's name as it was given, or its own. jumuah: the day is a Friday called Jumu'ah.
export function eventTitle(s, key, jumuah = false) {
  const title = ((s.events[key] && s.events[key].title) || "").trim() || EVENT[key].title;
  // "Dhuhr at work" becomes "Jumu'ah at work"; any other name for Dhuhr gives way to Jumu'ah
  if (!jumuah) return title;
  return /^Dhuhr\b/.test(title) ? title.replace(/^Dhuhr\b/, "Jumu'ah") : "Jumu'ah";
}

// The events that go in the file: the windows switched on, with titles and lengths.
export function events(s, w = windows(s)) {
  const list = [];
  for (const x of w.windows) {
    const cfg = s.events[x.key];
    if (!cfg || !cfg.on) continue;
    const title = eventTitle(s, x.key, x.info === "jumuah");
    const short = s.length === "start" && EVENT[x.key].kind === "prayer";
    const end = short ? x.start + Math.max(1, s.startMinutes) * MIN : x.end;
    list.push({ ...x, title, end, windowEnd: x.end, alarm: cfg.alarm });
  }
  return list;
}

// ── one day, as the page shows it ────────────────────────────────────────────
// The sun's height above the horizon in degrees at an instant, and whether it's still
// before its highest point, from the same position the times use.
export function sunHeight(t, lat, lon) {
  const { decl, eqt } = sun(t / DAY + 2440587.5);
  const hour = wrap(t / HOUR + lon / 15 + eqt, 24) - 12;
  return { height: asin(sin(lat) * sin(decl) + cos(lat) * cos(decl) * cos(hour * 15)), morning: hour < 0 };
}
// The sky's colour at an instant. up: whether the sun is over the horizon, which the day's
// own sunrise and sunset decide.
export function skyAt(t, place, up) {
  const { height, morning } = sunHeight(t, place.lat, place.lon);
  if (up) return height >= 10 ? "day" : morning ? "morning" : "low";
  return height < -12 ? "night" : height < -6 ? "plum" : morning ? "rose" : "ember";
}
// The sky between two instants, minute by minute, with runs of one colour joined.
export function skyRuns(from, to, place, up) {
  const out = [];
  for (let t = from; t < to; t += MIN) {
    const sky = skyAt(t + MIN / 2, place, typeof up === "function" ? up(t + MIN / 2) : up);
    const end = Math.min(t + MIN, to);
    if (out.length && out[out.length - 1].sky === sky) out[out.length - 1].end = end;
    else out.push({ sky, start: t, end });
  }
  return out;
}

// Where a day begins: its Fajr, or the middle of the night before it when it has none.
function dayStart(t, before, s) {
  if (!isNaN(t.fajr)) return roundTo(t.fajr, s.rounding === "safe" ? "ceil" : "round");
  return roundTo(((before.polar ? t.sunset - DAY : before.sunset) + t.sunrise) / 2, "round");
}
const shownKeys = (s) => EVENTS.filter((e) => (e.key === "asr" ? s.asr !== "both" : e.key === "asr1" || e.key === "asr2" ? s.asr === "both" : e.kind !== "gap" || s.events[e.key].on)).map((e) => e.key);

// One day from its Fajr to the next: the windows that are always shown, the optional ones
// that are switched on, and where the day begins and ends. The file's switches for prayers
// and makrooh times don't matter here.
export function dayView(date, s) {
  const on = (d) => windows({ ...s, range: { start: d, end: d } });
  const w = on(date), t = w.days[0];
  if (t.polar) return { date, polar: true, t, windows: [], notes: w.notes, from: NaN, to: NaN, after: null };
  const tomorrow = addDays(date, 1), nw = on(tomorrow), next = nw.days[0];
  const keys = shownKeys(s);
  const dress = (x) => ({ ...x, kind: EVENT[x.key].kind, title: eventTitle(s, x.key, x.info === "jumuah"), up: x.start >= roundTo(t.sunrise, "floor") && x.end <= roundTo(t.sunset, "ceil") });
  const list = w.windows.filter((x) => keys.includes(x.key)).map(dress);
  for (const x of list) {
    x.startByRule = (x.key === "fajr" && t.adjusted.fajr) || (x.key === "isha" && t.adjusted.isha);
    x.endByRule = (x.key === "maghrib" && t.adjusted.isha && !isNaN(t.isha)) || (x.key === "isha" && s.ishaEnd === "fajr" && !!next.adjusted.fajr);
  }
  let to = next.polar ? roundTo((t.sunset + t.sunrise + DAY) / 2, "round") : dayStart(next, t, s);
  for (const x of list) to = Math.max(to, x.end);
  const first = nw.windows.find((x) => EVENT[x.key].kind === "prayer" && keys.includes(x.key));
  return { date, polar: false, t, windows: list, notes: w.notes, from: dayStart(t, dayTimes(addDays(date, -1), s), s), to, after: first ? { ...dress(first), up: false } : null };
}

// The day whose view is on now: until Fajr that's still the day before.
export function prayerDay(s, now = Date.now()) {
  const d = todayAt(s.place.tz, now), t = dayTimes(d, s);
  if (t.polar) return d;
  const eve = addDays(d, -1), before = dayTimes(eve, s);
  return !before.polar && now < dayStart(t, before, s) ? eve : d;
}

// What's open at an instant of a day's view: the prayer opened last (`prayer`), any other
// prayer still open (`also`), the makrooh time it's in, and the next prayer.
export function moment(v, now) {
  const open = v.windows.filter((x) => now >= x.start && now < x.end);
  const prayers = open.filter((x) => x.kind === "prayer");
  const prayer = prayers.reduce((a, x) => (!a || x.start >= a.start ? x : a), null);
  const makrooh = open.find((x) => x.kind === "makrooh") || null;
  const next = v.windows.filter((x) => x.kind === "prayer" && x.start > now).reduce((a, x) => (!a || x.start < a.start ? x : a), null) || v.after;
  return { prayer, also: prayers.find((x) => x !== prayer && x.end !== prayer.end) || null, makrooh, next, current: prayer || makrooh };
}

// The makrooh time inside a window that hasn't ended by then, cut to fit it: cautious rounding
// ends one a minute after the prayer it closes.
export function makroohIn(v, w, then = w.start) {
  const m = v.windows.find((x) => x.kind === "makrooh" && x.start >= w.start && x.start < w.end && x.end > then);
  return m ? { ...m, end: Math.min(m.end, w.end) } : null;
}

// The time left at which a window is close to closing: 20 minutes, or the last quarter of
// a shorter window.
export const CLOSING = 20 * MIN;
export const isClosing = (w, now) => w.end - now <= Math.min(CLOSING, (w.end - w.start) / 4);

// Where the place's clock changes between two instants: { at, minutes }, or null.
export function clockChange(from, to, tz) {
  const a = zoneOffset(from, tz), b = zoneOffset(to, tz);
  if (a === b) return null;
  let lo = from, hi = to;
  while (hi - lo > MIN) {
    const mid = Math.floor((lo + hi) / 2 / MIN) * MIN;
    if (mid <= lo || mid >= hi) break;
    if (zoneOffset(mid, tz) === a) lo = mid; else hi = mid;
  }
  return { at: hi, minutes: (b - a) / MIN };
}
// How many minutes the clock has moved by a day's daylight since the day before.
export function clockShift(date, s) {
  const noon = (d) => zoneOffset(parseDate(d) + 12 * HOUR - (s.place.lon / 15) * HOUR, s.place.tz);
  return (noon(date) - noon(addDays(date, -1))) / MIN;
}

// ── the quick ranges ─────────────────────────────────────────────────────────
export const MOVING = ["30", "90", "12"]; // these start from today at every visit
export function presetRange(kind, today) {
  if (kind === "30") return { start: today, end: addDays(today, 29) };
  if (kind === "90") return { start: today, end: addDays(today, 89) };
  if (kind === "12") return { start: today, end: addDays(addYears(today, 1), -1) };
  if (kind === "year") return { start: today, end: today.slice(0, 4) + "-12-31" };
  return nextRamadan(today);
}
// The moving range some dates could have been saved from, going by their length.
export function presetOf(range) {
  if (!parseDate(range.start) || !parseDate(range.end)) return "";
  return MOVING.find((k) => presetRange(k, range.start).end === range.end) || "";
}

// ── the .ics file ────────────────────────────────────────────────────────────
export function escapeText(v) {
  return String(v).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
}
// Lines longer than 75 bytes continue on the next line after a space (RFC 5545 3.1),
// never splitting a UTF-8 character.
export function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = "", size = 0, limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > limit) { parts.push(cur); cur = ""; size = 0; limit = 74; }
    cur += ch;
    size += n;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}
const icsUtc = (t) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// Formats a UTC instant as a wall-clock time at the place.
export function clock(t, tz, h12 = true) {
  if (isNaN(t)) return "–";
  return new Intl.DateTimeFormat("en-US", { timeZone: tz || undefined, hour: "numeric", minute: "2-digit", hour12: h12 }).format(t);
}

// The same time as its figures and, on a 12-hour clock, its half of the day.
export function clockParts(t, tz, h12 = true) {
  const [time, half = ""] = clock(t, tz, h12).split(/\s/);
  return { time, half };
}

// A short id for the place, so files for two places don't overwrite each other's events.
function placeId(p) {
  return `${(+p.lat).toFixed(3)}_${(+p.lon).toFixed(3)}`.replace(/-/g, "m");
}

export function makeIcs(s, list = events(s), now = Date.now()) {
  const stamp = icsUtc(now);
  const tz = s.place.tz;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//areeb//Prayer Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(s.calName || "Prayer times")}`];
  if (tz) lines.push(`X-WR-TIMEZONE:${tz}`);
  const pid = placeId(s.place);
  const byDay = {};
  for (const e of list) (byDay[e.date] = byDay[e.date] || []).push(e);
  for (const e of list) {
    lines.push("BEGIN:VEVENT", `UID:${e.date}-${e.key}-${pid}@areeb-ece.github.io`, `DTSTAMP:${stamp}`,
      `DTSTART:${icsUtc(e.start)}`, `DTEND:${icsUtc(e.end)}`, `SUMMARY:${escapeText(e.title)}`);
    const desc = [];
    if (e.end !== e.windowEnd) desc.push(`Until ${clock(e.windowEnd, tz, s.clock !== "24")}`);
    if (s.withTimes) desc.push(byDay[e.date].map((x) => `${x.title}: ${clock(x.start, tz, s.clock !== "24")}`).join("\n"));
    if (desc.length) lines.push(`DESCRIPTION:${escapeText(desc.join("\n\n"))}`);
    if (s.withLocation && s.place.name) lines.push(`LOCATION:${escapeText(s.place.name)}`);
    lines.push(`TRANSP:${s.busy ? "OPAQUE" : "TRANSPARENT"}`);
    if (e.alarm !== "" && e.alarm != null && isFinite(+e.alarm)) {
      const m = +e.alarm;
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(e.title)}`, m > 0 ? `TRIGGER:-PT${m}M` : "TRIGGER:PT0S", "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// ── checking the settings ────────────────────────────────────────────────────
// Plain-English problems that stop a file being made, keyed by the field to fix.
export const ADJUST = [["fajr", "Fajr"], ["sunrise", "Sunrise"], ["dhuhr", "Dhuhr"], ["asr", "Asr"], ["maghrib", "Maghrib"], ["isha", "Isha"]];
export function problems(s) {
  const p = {};
  const { lat, lon, tz } = s.place;
  if (lat === null || lon === null || !isFinite(lat) || !isFinite(lon)) p.place = "Choose a city, use your location, or enter coordinates.";
  else if (Math.abs(lat) > 90 || Math.abs(lon) > 180) p.place = "Latitude runs from −90 to 90 and longitude from −180 to 180.";
  if (!tz) { if (!p.place) p.tz = "Choose the time zone for these coordinates."; }
  else if (!validZone(tz)) p.tz = `\u201c${tz}\u201d isn\u2019t a time zone this browser knows.`;
  const a = parseDate(s.range.start), b = parseDate(s.range.end);
  if (!a || !b) p.range = "Pick a first and last day.";
  else if (b < a) p.range = "The last day is before the first.";
  else if (s.range.end >= addYears(s.range.start, 1)) p.range = `A file can cover up to a year: the last day can be ${plainDate(addDays(addYears(s.range.start, 1), -1))} at the latest.`;
  for (const [k, lo, hi] of [["fajrAngle", 1, 30], ["ishaAngle", 1, 30], ["maghribAngle", 0, 20]]) {
    if (!(s[k] >= lo && s[k] <= hi)) p[k] = `Use an angle from ${lo}° to ${hi}°.`;
  }
  for (const [k, label, lo, hi, used = true] of [["ishaMinutes", "Isha after Maghrib", 0, 300, s.ishaMode === "minutes"], ["ishaRamadan", "Isha in Ramadan", 0, 300, s.ishaMode === "minutes"],
    ["maghribMinutes", "Maghrib after sunset", 0, 60, s.maghribMode === "minutes"], ["dhuhrMinutes", "Dhuhr after zawal", 0, 30], ["mkSunrise", "The sunrise makrooh time", 0, 60],
    ["mkZawal", "The istiwa makrooh time", 0, 60, s.mkZawalMode === "minutes"], ["mkSunset", "The sunset makrooh time", 0, 60], ["startMinutes", "Event length", 1, 240, s.length === "start"]]) {
    if (used && !(s[k] >= lo && s[k] <= hi)) p[k] = `${label}: use ${lo} to ${hi} minutes.`;
  }
  const far = ADJUST.filter(([k]) => !(Math.abs(s.adjust[k]) <= 60));
  if (far.length) p.adjust = `Adjust ${far.map(([, l]) => l).join(", ")} by up to 60 minutes either way.`;
  return p;
}
const plainDate = (d) => new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(parseDate(d));
function validZone(tz) {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch (e) { return false; }
}

// ── the timetable ────────────────────────────────────────────────────────────
// Optional columns beyond the prayers, for the timetable and the PDF. how: which way
// cautious rounding moves the time (a prayer starts on the next minute, a makrooh time
// starts on the minute before, and so on).
export const EXTRA_COLUMNS = [
  { key: "ishraq", label: "Ishraq", hint: "the sunrise makrooh time ends", how: "ceil" },
  { key: "istiwa", label: "Istiwa", hint: "the istiwa makrooh time begins", how: "floor" },
  { key: "zawal", label: "Zawal", hint: "true noon", how: "round" },
  { key: "mkSet", label: "Sunset makrooh", hint: "the sunset makrooh time begins", how: "floor" },
  { key: "midnight", label: "Midnight", hint: "halfway through the night", how: "floor" },
  { key: "third", label: "Last third", hint: "the last third of the night begins", how: "ceil" },
];
const DAY_ORDER = ["fajr", "sunrise", "ishraq", "istiwa", "zawal", "dhuhr", "asr1", "dhuhrEnd", "asr2", "mkSet", "asrEnd", "asr2End", "maghrib", "isha", "ishaEnd", "midnight", "third"];
const EXTRA_EVENT = { mkSet: "sunset", third: "third" }; // the extra columns an event names

// The timetable's columns in the order of the day: the prayers, sunrise and where Isha ends,
// so each time closes the one before it. Where a setting breaks that on any of `days`
// (windows().days), a column says where Dhuhr or Asr ends. Asr is there once or twice, with
// any of EXTRA_COLUMNS switched on in `extras` ({ key: true }). Renamed events keep their name.
export function tableColumns(s, extras = {}, days = []) {
  const both = s.asr === "both";
  const asr = both ? ["asr1", "asr2"] : [s.asr === "hanafi" ? "asr2" : "asr1"];
  const name = (k) => eventTitle(s, k);
  const asrName = both ? "Asr" : name("asr");
  const cols = [{ key: "fajr", label: name("fajr"), how: "ceil" }, { key: "sunrise", label: "Sunrise", how: "floor" }, { key: "dhuhr", label: name("dhuhr"), how: "ceil" },
    ...asr.map((k) => ({ key: k, label: both ? name(k) : asrName, how: "ceil" })),
    { key: "maghrib", label: name("maghrib"), how: "ceil" }, { key: "isha", label: name("isha"), how: "ceil" }, { key: "ishaEnd", label: `${name("isha")} ends`, how: "floor" }];
  const apart = (end, next) => days.some((t) => Math.abs(t[end] - t[next]) >= 1000);
  if (apart("dhuhrEnd", asr[0])) cols.push({ key: "dhuhrEnd", label: `${name("dhuhr")} ends`, how: "floor", ends: true });
  const asrEnd = both ? "asr2End" : "asrEnd";
  if (apart(asrEnd, "maghrib")) cols.push({ key: asrEnd, label: `${asrName} ends`, how: "floor", ends: true });
  for (const x of EXTRA_COLUMNS) {
    if (!extras[x.key]) continue;
    const e = EXTRA_EVENT[x.key], named = e && name(e) !== EVENT[e].title;
    cols.push({ key: x.key, label: named ? name(e) : x.label, how: x.how, extra: true });
  }
  return cols.sort((x, y) => DAY_ORDER.indexOf(x.key) - DAY_ORDER.indexOf(y.key));
}

// A column's time on a day (UTC ms), rounded to the minute the way the file rounds it.
export function columnTime(t, col, s) {
  const v = t[col.key];
  if (v === undefined || isNaN(v)) return NaN;
  return Math[s.rounding === "safe" ? col.how : "round"](v / MIN) * MIN;
}
// Whether a cell's time came from the high-latitude rule.
export const fromRule = (t, col) => (col.key === "fajr" && t.adjusted.fajr) || (col.key === "isha" && t.adjusted.isha);

// The method by name. One chosen as Custom stays Custom while its numbers are left alone.
export const methodKey = (s) => (s.method === "custom" ? "custom" : matchMethod(s));
export const methodName = (s) => (METHODS[methodKey(s)] || { label: "Custom" }).label;
// The method's numbers: "Fajr 15°, Isha 15°".
export function methodNumbers(s) {
  const deg = (v) => `${+v.toFixed(2)}°`;
  const parts = [`Fajr ${deg(s.fajrAngle)}`];
  parts.push(s.ishaMode === "minutes" ? `Isha ${s.ishaMinutes} min after Maghrib${s.ishaRamadan ? `, ${s.ishaRamadan} in Ramadan` : ""}` : `Isha ${deg(s.ishaAngle)}`);
  if (s.maghribMode === "angle") parts.push(`Maghrib ${deg(s.maghribAngle)}`);
  else if (s.maghribMode === "minutes" && s.maghribMinutes) parts.push(`Maghrib ${s.maghribMinutes} min after sunset`);
  return parts.join(", ");
}
// Whether any time was moved by minutes.
export const movedByHand = (s) => !!s.dhuhrMinutes || ADJUST.some(([k]) => s.adjust[k]);
// How the times were worked out, for the page and the printed month. A named method doesn't
// list its angles. changed: says so when a time was moved by hand.
export function source(s, { changed = false } = {}) {
  const named = methodKey(s) !== "custom", extra = s.maghribMode === "minutes" && s.maghribMinutes;
  const by = named ? `the ${methodName(s)} method${extra ? ` with Maghrib ${s.maghribMinutes} min after sunset` : ""}` : `a custom method (${methodNumbers(s)})`;
  const asr = { shafii: "Mithl", hanafi: "Mithlain", both: "Mithl and Mithlain" }[s.asr];
  return `Worked out from the sun's position by ${by}${changed && movedByHand(s) ? ", changed by hand" : ""}, with Asr by ${asr}. Your mosque's times may differ.`;
}

// What moved the times away from the method's own, for the same timetable ("" for nothing).
export function changesSummary(s) {
  const parts = [];
  const moved = ADJUST.filter(([k]) => s.adjust[k]).map(([k, l]) => `${l} ${s.adjust[k] > 0 ? "+" : "−"}${Math.abs(s.adjust[k])} min`);
  if (moved.length) parts.push(moved.join(", "));
  if (s.dhuhrMinutes) parts.push(`Dhuhr ${s.dhuhrMinutes} min after zawal`);
  if (s.place.elevation) parts.push(`elevation ${s.place.elevation} m`);
  if (s.rounding === "safe") parts.push("rounded cautiously");
  return parts.length ? "Changed by hand: " + parts.join(" · ") : "";
}
