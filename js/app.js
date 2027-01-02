/* The page: four views (times, calendar file, print, setup) and the first visit. Times and
   files come from js/core.js and js/pdf.js, sentences from js/words.js, and the drawing of
   the day from js/band.js. This file holds the settings, the controls and the wiring. */
import * as C from "./core.js";
import * as T from "./words.js";
import { band, ruler, stripes } from "./band.js";
import { timetablePdf, timetableSheets } from "./pdf.js";
import { CITIES, cityLabel } from "./cities.js";

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const KEY = "prayercalendar.settings";
const BROWSER_TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { return "UTC"; } })();
const esc = (s) => T.typographic(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const VIEWS = ["times", "file", "print", "setup"];
const QUESTIONS = ["place", "method", "asr", "dates"]; // asked in this order on a first visit
const CAST_MS = 420; // the slide of the light, --cast in css/style.css

let S = load();
const ui = {
  view: "", // the view that's showing
  day: null, // the day being looked at; null follows now
  pick: null, // the window picked by hand
  last: "asr", // the window the light was on, kept while stepping through days
  month: "", // the month showing in a long list of days
  q: null, // the open question in Setup
  reached: 0, // how far a first run has got
  undo: null, // the settings before a reset
  setupFirst: false, // Setup was opened from the first visit, before there's a place
};
let version = 0; // goes up with every change, so worked-out days are used again until then

// ── the settings ─────────────────────────────────────────────────────────────
function load() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  const s = C.mergeSettings(saved);
  const placed = s.place.lat !== null && s.place.lon !== null;
  if (!placed) {
    s.place = { ...s.place, name: "", lat: null, lon: null, tz: BROWSER_TZ };
    // A first visit, or an older save from before a place was picked. Neither question has an
    // answer until it's given, unless the older save already moved off the defaults.
    const old = saved && !saved.setup;
    if (!saved || old) s.setup = { method: !!old && C.matchMethod(s) !== "isna", asr: !!old && s.asr !== "shafii", done: false };
    s.setup.done = false;
  }
  // first visit: the paper size where the visitor is (Letter in the Americas that use it, A4 elsewhere)
  if (!saved || !saved.pdf) s.pdf.paper = /-(US|CA|MX|PH|CL|CO|VE|GT|CR|PA|DO|PR)$/i.test(navigator.language || "") ? "letter" : "a4";
  if (!C.parseDate(s.range.start) || !C.parseDate(s.range.end)) s.range.preset = "30";
  // Dates from an older save may have been "Next 30 days" and the like: asked once, on Times.
  else if (saved.range.preset === undefined) s.range.preset = C.presetOf(s.range) ? "ask" : "";
  moveRange(s);
  return s;
}
// The moving ranges start from today.
function moveRange(s) {
  if (!C.MOVING.includes(s.range.preset)) return;
  Object.assign(s.range, C.presetRange(s.range.preset, C.todayAt(s.place.tz)));
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage blocked: this visit only */ }
}
function changed() {
  version++;
  save();
  render();
}

const today = () => C.todayAt(S.place.tz);
const fresh = () => !S.setup.done;
const placed = () => S.place.lat !== null && S.place.lon !== null;
// What stops the times, and what stops the list of days and the files.
function blocked() {
  const p = C.problems(S), { range, ...rest } = p;
  const k = Object.keys(rest)[0];
  return { all: p, day: k ? { key: k, text: rest[k] } : null, range: range || "", any: Object.keys(p).length > 0 };
}
const memo = {};
function once(name, key, make) {
  const k = version + "|" + key;
  if (!memo[name] || memo[name].k !== k) memo[name] = { k, v: make() };
  return memo[name].v;
}
const theDays = () => once("days", "", () => C.windows(S));
const theDay = (d) => once("day", d, () => C.dayView(d, S));
const homeDay = () => C.prayerDay(S);

// ── small pieces ─────────────────────────────────────────────────────────────
const canvas = document.createElement("canvas").getContext("2d");
function measure(text, size, bold) {
  canvas.font = `${bold ? 700 : 500} ${size}px Commissioner, "Segoe UI", system-ui, sans-serif`;
  return canvas.measureText(text).width;
}
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const wide = matchMedia("(min-width: 960px)");
const say = (t) => { $("say").textContent = ""; requestAnimationFrame(() => { $("say").textContent = t; }); };
const big = (t, hidden = "") => { const { time, half } = C.clockParts(t, S.place.tz, S.clock !== "24"); return `<span>${time}${half ? `<small>${hidden}${half}</small>` : ""}</span>`; };
const lnk = (text, attrs) => `<button class="lnk" type="button" ${attrs}>${text}</button>`;
const FAR_NORTH = 'data-setup="place" data-open="coordDisc" data-focus="highLat"';

// Puts new markup in place without losing the keyboard's place in it. id: the attribute that
// names the same thing in the old and the new.
function refill(el, html, id) {
  if (el._html === html) return;
  const on = el.contains(document.activeElement) ? document.activeElement : null;
  const at = on && on.closest(`[${id}]`), k = at && at.getAttribute(id);
  el.innerHTML = el._html = html;
  if (k) { const n = el.querySelector(`[${id}="${CSS.escape(k)}"]`); if (n) n.focus({ preventScroll: true }); }
}

// ── views ────────────────────────────────────────────────────────────────────
function viewNow() {
  const h = location.hash.slice(1);
  if (fresh() || !placed()) return h === "setup" && (placed() || ui.setupFirst) ? "setup" : "first";
  return VIEWS.includes(h) ? h : "times";
}
function route() {
  const v = viewNow(), moved = v !== ui.view;
  ui.view = v;
  if (moved && v === "times") { ui.day = ui.pick = null; }
  render();
  if (moved) scrollTo(0, 0);
}
function go(v, focus) {
  if (location.hash === "#" + v) route();
  else location.hash = v; // hashchange calls route
  if (focus) setTimeout(focus, 0);
}
function openSetup(q, disc, focus) {
  ui.q = q;
  if (disc) $(disc).open = true;
  go("setup", () => {
    render();
    const el = (focus && ($$(`#${focus} input:checked`)[0] || $(focus))) || $("q-" + q);
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: focus ? "center" : "nearest" });
  });
}

function render() {
  const v = ui.view;
  for (const x of ["first", ...VIEWS]) $("view-" + x).hidden = x !== v;
  const nav = !fresh() && placed();
  $("nav").hidden = !nav;
  document.body.classList.toggle("has-nav", nav);
  $$("#nav a").forEach((a) => { if (a.hash === "#" + v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  document.title = { times: "Prayer Calendar", first: "Prayer Calendar", file: "Calendar file, Prayer Calendar", print: "Print, Prayer Calendar", setup: "Setup, Prayer Calendar" }[v];
  $("resetRow").hidden = fresh() && !ui.undo;
  ({ first: drawFirst, times: drawTimes, file: drawFile, print: drawPrint, setup: drawSetup })[v]();
  document.body.classList.remove("loading");
}

// ── the cast light ───────────────────────────────────────────────────────────
let slide = 0;
// Draws the band and its wedge into an svg, sliding the wedge's top edge from where it was.
function cast(svg, v, o, move) {
  const W = svg.clientWidth || innerWidth;
  const at = (from) => band(v, { W, place: S.place, tz: S.place.tz, measure, id: svg.id + "-hatch", ...o, from });
  const put = (r) => {
    svg.setAttribute("viewBox", `0 0 ${W} ${r.height}`);
    svg.style.setProperty("height", r.height + "px");
    svg.innerHTML = r.svg;
  };
  const r = at(null), before = svg._edges;
  cancelAnimationFrame(slide);
  svg._edges = r.edges;
  svg._at = r.at;
  put(r);
  if (!move || !before || !r.edges || calm.matches || svg._w !== W || before.join() === r.edges.join()) { svg._w = W; return; }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, Math.max(0, (t - t0) / CAST_MS)), e = 1 - (1 - p) ** 3;
    put(p < 1 ? at(r.edges.map((b, i) => before[i] + (b - before[i]) * e)) : r);
    if (p < 1) slide = requestAnimationFrame(step);
  };
  put(at(before));
  slide = requestAnimationFrame(step);
}

const EXAMPLE = { name: "Toronto, Canada", lat: 43.65, lon: -79.38, tz: "America/Toronto", elevation: 0 };
function drawFirst() {
  const s = { ...C.defaultSettings(), place: EXAMPLE }, v = C.dayView("2027-01-01", s), w = v.windows.find((x) => x.key === "asr");
  const svg = $("egCast");
  cast(svg, v, { cast: w, now: null, place: EXAMPLE, tz: EXAMPLE.tz }, false);
  $("egLit").style.setProperty("--stripes", stripes(w, EXAMPLE));
}

// What the panel says and which window the light falls from.
function panel(v, now) {
  const m = now === null ? null : C.moment(v, now);
  let w = ui.pick && v.windows.find((x) => x.key === ui.pick);
  const picked = !!w;
  if (m && w && m.current === w) w = null;
  if (!m && !w) w = v.windows.find((x) => x.key === ui.last) || v.windows.find((x) => x.key.startsWith("asr") && ui.last.startsWith("asr")) || v.windows.find((x) => x.kind === "prayer");
  if (w) {
    const a = C.clockParts(w.start, S.place.tz, S.clock !== "24"), b = C.clockParts(w.end, S.place.tz, S.clock !== "24");
    return { w, sig: `${w.key} ${w.start} ${picked}`, pre: true, back: !!m, html: `<p class="say">${esc(w.title)}</p><p class="big">${a.half === b.half ? `<span>${a.time}</span>` : big(w.start)} to ${big(w.end)}</p><p class="left">${T.span(w.end - w.start)}${picked ? ". " + esc(T.about(w, S)) : ""}</p>` };
  }
  if (!m) return { w: null, sig: "none", html: '<p class="say">No prayer times on this day.</p>' };
  const n = m.next;
  if (!m.current) {
    if (!n) return { w: null, sig: "none", html: '<p class="say">No prayer is open.</p>' };
    return { w: n, ghost: true, sig: `next ${n.key} ${n.start}`, count: (t) => `In ${T.span(n.start - t)}`, html: `<p class="say">No prayer is open. ${esc(n.title)} opens at</p><p class="big">${big(n.start)}</p><p class="left"><span id="count" aria-hidden="true"></span><span class="vh" id="countSay" aria-live="off"></span></p>` };
  }
  const c = m.current, mk = m.prayer && m.makrooh;
  const then = !n ? "" : n.start === c.end ? `, then ${esc(n.title)}` : `. Next is ${esc(n.title)} at ${T.time(n.start, S)}`;
  const more = (m.also ? `. ${esc(m.also.title)} is open too, until ${T.time(m.also.end, S)}` : "") + (mk ? `.<br>Makrooh since ${T.time(mk.start, S)}` : "");
  return {
    w: c, now, sig: `${c.key} ${c.start} ${mk ? "mk" : ""}${m.also ? m.also.key : ""}`, count: (t) => (c.end - t < 60000 ? "Less than a minute left" : `${T.span(c.end - t)} left`),
    html: `<p class="say">${esc(c.title)} ${m.prayer ? "is open until" : "until"}</p><p class="big">${big(c.end)}</p><p class="left"><b id="count" aria-hidden="true"></b><span class="vh" id="countSay" aria-live="off"></span>${then}${more}</p>`,
  };
}

// ── times ────────────────────────────────────────────────────────────────────
function drawTimes(move = false) {
  const stop = blocked(), askZone = !!stop.day && stop.day.key === "tz" && !S.place.tz;
  $("timesAsk").hidden = !stop.day;
  $$("#timesAsk [data-zone-ask]")[0].hidden = !askZone;
  $("fixBox").hidden = !stop.day || askZone;
  for (const id of ["hero", "two"]) $(id).hidden = !!stop.day;
  for (const id of ["dPrev", "dNext"]) $(id).disabled = !!stop.day;
  if (stop.day) {
    $("zoneOff").hidden = $("btnToday").hidden = true;
    $("dayTitle").textContent = T.longDate(today(), today());
    $("daySub").textContent = T.shortPlace(S.place.name);
    $("fixText").textContent = stop.day.text;
    fillZones();
    return;
  }
  const now = Date.now(), home = homeDay(), t0 = today();
  if (ui.day === home) ui.day = null;
  const d = ui.day || home, v = theDay(d), live = d === home;
  const ok = !stop.range, lo = ok && S.range.start < home ? S.range.start : home, hi = ok && S.range.end > home ? S.range.end : home;

  const lead = C.clockLead(d, S.place.lon, S.place.tz);
  $("zoneOff").hidden = lead >= -2.5 && lead <= 5;
  $("zoneOffText").textContent = zoneMismatch();
  const night = live && d < t0 ? "Night of " : "";
  const title = night + T.longDate(d, t0, !live && !wide.matches);
  if ($("dayTitle").textContent !== title) $("dayTitle").textContent = title;
  $("daySub").textContent = [S.hijri && T.hijriText(d), T.shortPlace(S.place.name)].filter(Boolean).join(", ");
  $("btnToday").hidden = live;
  $("dPrev").disabled = d <= lo;
  $("dNext").disabled = d >= hi;

  const lit = $("lit"), svg = $("cast");
  if (v.polar) {
    svg.innerHTML = ""; svg._edges = null; svg.style.setProperty("height", "0");
    lit.className = "lit off"; lit.style.removeProperty("--stripes");
    refill($("litText"), '<p class="say">No sunrise or sunset</p><p class="left">The sun stays up or down all day.</p>', "data-none");
    $("btnNow").hidden = true; $("ruler").innerHTML = ""; $("ruler").style.setProperty("display", "none");
  } else {
    const p = panel(v, live ? now : null);
    if (p.w) ui.shown = p.w.key;
    cast(svg, v, { cast: p.w, ghost: p.ghost, now: live ? now : null }, move);
    const holds = p.w && p.w.kind === "prayer" && !!C.makroohIn(v, p.w);
    const ruled = !!p.w && !p.ghost && (!p.pre || holds);
    const r = ruled && ruler(p.w, v, { W: svg.clientWidth, now: p.now ?? null, s: S });
    lit.className = "lit " + (!p.w || p.ghost ? "off" : [p.w.up ? "up" : "down", p.pre ? "pre" : "", ruled ? (r.label ? "" : "tight") : "bare", !p.pre && C.isClosing(p.w, now) ? "soon" : ""].filter(Boolean).join(" "));
    if (p.w && !p.ghost) lit.style.setProperty("--stripes", stripes(p.w, S.place)); else lit.style.removeProperty("--stripes");
    // the words are a live region, so they're only written when the window changes
    const sig = `${d} ${p.sig} ${p.html}`;
    if (lit._sig !== sig) { lit._sig = sig; $("litText").innerHTML = p.html; $("litText")._html = null; if (p.count) $("countSay").textContent = p.count(now); }
    lit._count = p.count;
    if (p.count) $("count").textContent = p.count(now);
    $("btnNow").hidden = !(p.pre && p.back);
    $("ruler").style.setProperty("display", ruled ? "block" : "none");
    if (ruled) { $("ruler").setAttribute("viewBox", `0 0 ${svg.clientWidth} ${r.height}`); $("ruler").innerHTML = r.svg; }
    drawWindows(v, p, live ? now : null);
  }
  if (v.polar) { refill($("windows"), "", "data-pick"); notes($("dayNotes"), []); }
  $("source").textContent = T.typographic(C.source(S, { changed: true }));
  drawDays(d, t0, stop.range);
}

function drawWindows(v, p, now) {
  const star = '<span aria-hidden="true">*</span>';
  refill($("windows"), v.windows.map((w) => {
    const open = now !== null && now >= w.start && now < w.end;
    const mk = w.kind === "makrooh";
    return `<button class="row${mk ? " mk" : ""}" type="button" data-pick="${w.key}" aria-pressed="${!!p.w && !p.ghost && p.w.key === w.key}"><span class="nm">${mk ? '<i class="hx" aria-hidden="true"></i>' : ""}<span>${esc(w.title)}</span><span class="vh">${open ? (w.kind === "prayer" ? ", open now" : ", now") : ""},</span></span><span>${T.timeRange(w.start, w.end, S, w.startByRule ? star : "", w.endByRule ? star : "")}</span></button>`;
  }).join(""), "data-pick");
  const ruled = v.windows.some((w) => w.startByRule || w.endByRule);
  notes($("dayNotes"), [ruled && ruleLine(v.t.adjusted.dark), ...noteLines(v.notes, false)]);
}
const notes = (el, list) => refill(el, list.filter(Boolean).map((t) => `<p>${t}</p>`).join(""), "data-open");
const ruleLine = (dark) => `* ${esc(T.ruleNote(S, dark))} ${lnk("Change it", FAR_NORTH)}`;

// What the settings left out, or ended somewhere else, and on which days.
function noteLines(n, many) {
  const items = [], day = (d) => T.monthDay(d, today());
  const on = (a) => (many ? ` on ${a.length === 1 ? day(a[0]) : `${a.length} days, ${day(a[0])} to ${day(a[a.length - 1])}`}` : "");
  const title = (k) => esc(C.eventTitle(S, k));
  const shown = (k) => (k === "gap" || k === "third" ? S.events[k].on : k === "asr" ? S.asr !== "both" : k === "asr1" || k === "asr2" ? S.asr === "both" : true);
  const miss = [...new Set(n.missing.map((x) => x.split(" ")[1]))].filter(shown);
  if (miss.length) items.push(`${many ? "Some days have" : "This day has"} no ${T.listOf(miss.map(title)).replace(/ and (?=[^ ]*$)/, " or ")}, as the sky never gets fully dark. ${lnk("Set them by a rule", FAR_NORTH)}`);
  const empty = {};
  for (const x of n.empty) { const [d, k] = x.split(" "); if (shown(k)) (empty[k] = empty[k] || []).push(d); }
  for (const [k, ds] of Object.entries(empty)) items.push(`${title(k)} has no time left${on(ds)}: with these settings it would close before it opens. ${k === "isha" ? lnk("Change when Isha ends", 'data-setup="night"') : ""}`);
  if (n.openMaghrib.length) items.push(`${title("maghrib")} ends at the middle of the night${on(n.openMaghrib)}, as ${title("isha")} has no opening time.`);
  if (n.lastNight.length) items.push(`${title("isha")} is left out${on(n.lastNight)}: the sun doesn\u2019t rise or set the next day, so there\u2019s no end to work out.`);
  if (many && n.polar.length) items.push("Days with no sunrise or sunset have no events in the calendar file.");
  return items;
}
function zoneMismatch() {
  if (!placed() || !S.place.tz || C.problems(S).tz) return "";
  const lead = C.clockLead(ui.day || today(), S.place.lon, S.place.tz);
  return lead < -2.5 || lead > 5 ? `${S.place.tz.replace(/_/g, " ")} time doesn\u2019t fit this place.` : "";
}

// ── the list of days ─────────────────────────────────────────────────────────
function rangeBox(problem, t0) {
  let text = "", btns = "";
  const names = { 30: "the next 30 days", 90: "the next 3 months", 12: "the next 12 months" };
  if (problem) { text = problem; btns = '<button class="btn b2" type="button" data-setup="dates">Change the dates</button>'; }
  else if (S.range.end < t0) { text = `These dates ended on ${T.monthDay(S.range.end, t0)}.`; btns = '<button class="btn" type="button" data-range="30">Use the next 30 days</button>'; }
  else if (S.range.preset === "ask" && S.range.start < t0) {
    const k = C.presetOf(S.range);
    text = `These dates were saved as ${T.rangeText(S.range.start, S.range.end, t0)}. Show ${names[k]} at each visit instead?`;
    btns = `<button class="btn" type="button" data-range="${k}">Yes, from today</button><button class="btn b2" type="button" data-range="">Keep these dates</button>`;
  }
  $("rangeBox").hidden = !text;
  $("rangeText").textContent = text;
  refill($("rangeBtns"), btns, "data-range");
}

function drawDays(d, t0, problem) {
  rangeBox(problem, t0);
  const bad = !!problem;
  $("monthLine").hidden = $("times").hidden = bad;
  if (bad) { notes($("tableNotes"), []); return; }
  const w = theDays(), long = w.days.length > 31;
  const months = [...new Set(w.days.map((t) => t.date.slice(0, 7)))];
  if (!long) ui.month = "";
  else if (!months.includes(ui.month)) ui.month = months.includes(d.slice(0, 7)) ? d.slice(0, 7) : months[0];
  const days = long ? w.days.filter((t) => t.date.startsWith(ui.month)) : w.days;
  $("months").hidden = !long;
  $("monthTitle").className = long ? "vh" : "";
  $("monthTitle").textContent = T.monthName(days[0].date, t0);
  if (long) {
    refill($("monthPick"), months.map((m) => `<option value="${m}">${T.monthName(m + "-01", t0)}</option>`).join(""), "value");
    $("monthPick").value = ui.month;
    $("mPrev").disabled = ui.month === months[0];
    $("mNext").disabled = ui.month === months[months.length - 1];
  }

  const key = [version, ui.month, t0, wide.matches, innerWidth].join("|"), table = $("times");
  let on = "";
  if (table._key !== key) {
    table._key = key;
    on = table.contains(document.activeElement) && document.activeElement.dataset.date;
    buildTable(table, w, days, months.length > 1 && !long, t0);
  }
  const rows = $$("tr[data-date]", table), sel = rows.find((r) => r.dataset.date === d), stop = sel || rows.find((r) => r.dataset.date === t0) || rows[0];
  rows.forEach((r) => { r.setAttribute("aria-selected", String(r === sel)); r.tabIndex = r === stop ? 0 : -1; });
  const held = on && rows.find((r) => r.dataset.date === on); // the focus stays on its day when the list is laid out again
  if (held) held.focus({ preventScroll: true });
}

// The width of a time in tabular figures, which the canvas can't set: measured on the page.
function figures(text, size, squeeze) {
  const n = text.replace(/\D/g, "").length;
  return (n * $("figure").getBoundingClientRect().width * size) / 2000 + (text.length - n) * measure(":", size, true) - text.length * -squeeze * size;
}
// Widths for the columns: the same gap between the times everywhere, as wide as fits, and no
// heading wider than its column. Type sizes to try, largest first: [times, headings, letter
// spacing], and the least gap that keeps two times apart.
const SIZES = { wide: [[17, 15, 0], [15, 12, -0.02], [14, 12, -0.03]], phone: [[14, 12, -0.03], [13, 11, -0.04], [12, 10.5, -0.045]], narrow: [[12.5, 10.5, -0.045], [12, 10.5, -0.045], [11.5, 10.5, -0.045]] };
const GAP = { wide: 9, phone: 3, narrow: 3 };
function shareOut(cols, room) {
  const at = (g) => cols.map((c) => Math.max(c.cell + g, c.head + 5));
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  let lo = 0, hi = room;
  for (let i = 0; i < 30; i++) { const g = (lo + hi) / 2; if (sum(at(g)) > room) hi = g; else lo = g; }
  const list = at(lo), over = room - sum(list);
  return { list: list.map((w) => Math.max(1, w + over / list.length)), gap: lo };
}

function buildTable(table, w, days, heads, t0) {
  const all = C.tableColumns(S, {}, w.days), phone = !wide.matches;
  const lower = (list) => { const cols = all.filter((c) => !list.includes(c)); return { second: list, cols, h: T.halves(cols, days, S) }; };
  // on a phone the extra ends, and the second Asr, go on a second line of the row
  const extra = all.filter((c) => c.ends || (S.asr === "both" && c.key === "asr2")), last = all.filter((c) => extra.includes(c) || c.key === "ishaEnd");
  let second, cols, h;
  const hijri = S.hijri && !!C.hijri(days[0].date);
  // the Hijri column is as wide as its longest month name, where one shows
  const named = hijri && !phone ? days.map((t) => C.hijri(t.date)).filter((x, i) => !i || x.day === 1).map((x) => `${x.day} ${C.HIJRI_MONTHS[x.month - 1]}`) : [];
  const hijriWidth = named.length ? Math.max(96, 12 + Math.ceil(Math.max(...named.map((x) => measure(x, 15))))) : 0;
  table.style.setProperty("--hijri", `${hijriWidth}px`);
  const cell = (t, c, half) => {
    const v = C.columnTime(t, c, S);
    if (isNaN(v)) return "\u2013";
    const p = C.clockParts(v, S.place.tz, S.clock !== "24"), rule = C.fromRule(t, c);
    return p.time + (p.half && p.half !== half ? `<span class="half">${p.half}</span>` : "") + (rule ? '<span aria-hidden="true">*</span><span class="vh"> set by a rule</span>' : "");
  };
  const full = $("days").clientWidth || innerWidth - 32, room = phone ? full * 0.855 : full - 96 - hijriWidth;
  const cellWidth = (t, c, i, size, squeeze) => {
    const v = C.columnTime(t, c, S);
    if (isNaN(v)) return 0;
    const p = C.clockParts(v, S.place.tz, S.clock !== "24");
    return figures(p.time, size, squeeze) + (p.half && p.half !== h.main[i] ? measure(p.half, size * 0.68, true) + size * 0.1 : 0) + (C.fromRule(t, c) ? measure("*", size, true) : 0);
  };
  // a long name of your own breaks rather than push the times together
  const plain = C.tableColumns({ ...S, events: C.defaultSettings().events }, {}, w.days).flatMap((c) => T.typographic(c.label).split(/\s+/));
  const fit = ([size, head, squeeze]) => {
    const most = Math.max(...plain.map((x) => measure(x, head, true)));
    return shareOut(cols.map((c, i) => ({
      cell: Math.max(...days.map((t) => cellWidth(t, c, i, size, squeeze))),
      head: Math.min(most, Math.max(...T.typographic(c.label).split(/\s+/).map((x) => measure(x, head, true)))),
    })), room);
  };
  const sort = phone ? (innerWidth < 360 ? "narrow" : "phone") : "wide";
  let widths, size;
  search: for (const list of phone ? [extra, last] : [[], extra, last]) {
    ({ second, cols, h } = lower(list));
    for (size of SIZES[sort]) if ((widths = fit(size)).gap >= GAP[sort]) break search;
  }
  const span = cols.length + 1 + (hijri && !phone ? 1 : 0);
  ["--cell", "--head", "--squeeze"].forEach((k, i) => table.style.setProperty(k, size[i] + (i < 2 ? "px" : "em")));
  let html = `<caption class="vh">Opening times</caption><thead><tr><th scope="col"><span class="vh">Date</span></th>${hijri && !phone ? '<th scope="col" class="hj"><span class="vh">Hijri date</span></th>' : ""}${cols.map((c, i) => `<th scope="col">${esc(c.label)}${!h.main[i] ? "" : h.show[i] ? `<small>${h.main[i]}</small>` : `<span class="vh"> ${h.main[i]}</span>`}</th>`).join("")}</tr></thead><tbody>`;
  let month = days[0].date.slice(0, 7), rules = false, dark = false, hm = 0, first = true;
  for (const t of days) {
    const d = t.date, mo = d.slice(0, 7);
    if (heads && mo !== month) { html += `<tr class="month"><td colspan="${span}">${T.monthName(d, t0)}</td></tr>`; first = true; }
    month = mo;
    const shift = first && d === days[0].date ? 0 : C.clockShift(d, S);
    if (shift) { html += `<tr class="brk"><td colspan="${span}">Clocks go ${shift > 0 ? "forward" : "back"} ${Math.abs(shift) === 60 ? "1 hour" : `${Math.abs(shift)} minutes`}</td></tr>`; first = true; }
    const hj = hijri ? C.hijri(d) : null, name = hj && C.HIJRI_MONTHS[hj.month - 1];
    const says = `${T.longDate(d, t0)}${hj ? `, ${hj.day} ${name}` : ""}${d === t0 ? ", today" : ""}${t.polar ? "" : second.map((c) => `, ${esc(c.label)} ${T.time(C.columnTime(t, c, S), S)}`).join("")}`;
    const label = `${T.weekdayShort(d)} ${T.dayNumber(d)}`;
    const turn = phone && hj && hj.day === 1;
    html += `<tr class="${C.weekday(d) === 5 ? "fri" : ""}${first ? " first" : ""}${turn ? " turn" : ""}" data-date="${d}"${d === t0 ? ' aria-current="date"' : ""}><td><span class="vh">${says}</span><span aria-hidden="true"${d === t0 ? ' class="tod"' : ""}>${label}</span>${turn ? `<small aria-hidden="true">1 ${name}</small>` : ""}</td>`;
    if (hijri && !phone) { html += `<td class="hj" aria-hidden="true">${hj.day}${hj.month !== hm ? " " + name : ""}</td>`; hm = hj.month; }
    first = false;
    if (t.polar) { html += `<td class="words" colspan="${cols.length}">No sunrise or sunset</td></tr>`; continue; }
    html += cols.map((c, i) => `<td>${cell(t, c, h.main[i])}</td>`).join("") + "</tr>";
    if (cols.concat(second).some((c) => C.fromRule(t, c))) { rules = true; dark = dark || t.adjusted.dark; }
    if (second.length) html += `<tr class="sub" data-row="${d}" aria-hidden="true"><td colspan="${span}">${second.map((c) => `<span>${esc(c.label)} ${T.time(C.columnTime(t, c, S), S)}</span>`).join(", ")}</td></tr>`;
  }
  table.innerHTML = html + "</tbody>";
  $$("th:not(.hj)", table).slice(1).forEach((th, i) => th.style.setProperty("width", `${widths.list[i].toFixed(2)}px`));
  notes($("tableNotes"), [rules && ruleLine(dark), ...noteLines(w.notes, true)]);
}

// Looks at a day. It keeps the window the light was on, so stepping shows that window move.
function toDay(d, { focus = false } = {}) {
  if (!d) return;
  ui.last = ui.shown || ui.last;
  ui.pick = null;
  ui.day = d === homeDay() ? null : d;
  if (ui.month) ui.month = d.slice(0, 7);
  drawTimes(true);
  if (focus) { const tr = $("times").querySelector(`tr[data-date="${d}"]`); if (tr) { tr.focus({ preventScroll: true }); showRow(tr); } }
}
// Brings a day clear of the headings that stick over it and the phone's navigation. Measured
// here because older browsers don't apply scroll-margin to table rows.
function showRow(tr) {
  const r = tr.getBoundingClientRect(), under = tr.nextElementSibling, nav = $("nav").getBoundingClientRect();
  const top = $("times").tHead.getBoundingClientRect().height, foot = wide.matches || getComputedStyle($("nav")).position !== "fixed" ? innerHeight : nav.top;
  const bottom = under && under.matches(".sub") ? under.getBoundingClientRect().bottom : r.bottom;
  if (r.top < top) scrollBy(0, r.top - top);
  else if (bottom > foot) scrollBy(0, bottom - foot);
}
// Brings the day's heading, and so the light under it, into view.
const toPanel = () => scrollTo({ top: Math.max(0, $$(".day")[0].getBoundingClientRect().top + scrollY - 8), behavior: calm.matches ? "auto" : "smooth" });
function step(n) {
  const b = $(n < 0 ? "dPrev" : "dNext");
  if (b.disabled) return;
  toDay(C.addDays(ui.day || homeDay(), n));
}
function pick(key) {
  ui.pick = key;
  ui.last = key;
  drawTimes(true);
}

// ── calendar file ────────────────────────────────────────────────────────────
const ALARMS = [["", "No reminder"], ["0", "At start"], ["5", "5 minutes before"], ["10", "10 minutes before"], ["15", "15 minutes before"], ["30", "30 minutes before"], ["60", "1 hour before"]];

// Why there's no file to save, or "".
function whyNot(list) {
  const p = blocked();
  if (p.day) return p.day.key === "tz" && !S.place.tz ? "Waiting for the time zone." : p.day.text;
  if (p.range || !list || list.length) return p.range || "";
  if (!C.EVENTS.some((e) => S.events[e.key].on && (e.key === "asr" ? S.asr !== "both" : /^asr\d/.test(e.key) ? S.asr === "both" : true))) return "No events are switched on.";
  const w = theDays();
  return w.notes.polar.length === w.days.length ? "The sun doesn\u2019t rise or set on these dates, so there are no events." : "The events that are switched on have no time on these dates.";
}
function drawFile() {
  const ready = !blocked().any, list = ready ? once("events", "", () => C.events(S, theDays())) : null;
  $("fileTitle").textContent = `${T.shortPlace(S.place.name)}, ${T.rangeText(S.range.start, S.range.end, today())}`.replace(/Invalid Date.*/, "");
  $("btnDownload").disabled = !ready || !list.length;
  $("fileWhy").textContent = whyNot(list);
  drawEvents();
  fill();
  $("safeNote").hidden = S.rounding !== "safe";
  if ($("textDisc").open) $("viewIcs").textContent = ready ? once("text", "", () => C.makeIcs(S, list)) : "";
  $("btnCopy").disabled = !ready || !list.length;
}
function drawEvents() {
  const keys = C.EVENTS.filter((e) => (e.key === "asr" ? S.asr !== "both" : /^asr\d/.test(e.key) ? S.asr === "both" : true));
  const html = keys.map((e) => {
    const c = S.events[e.key], name = esc(e.title);
    return `<div class="e${c.on ? "" : " off"}" data-ev="${e.key}"><label class="ck"><input type="checkbox" data-id="${e.key}-on" data-ev-on aria-label="Include ${name}"${c.on ? " checked" : ""}></label>` +
      `<textarea class="in" rows="1" data-id="${e.key}-title" data-ev-title aria-label="Name of the ${name} event" autocomplete="off" spellcheck="false"></textarea>` +
      (c.on ? `<select class="in" data-id="${e.key}-alarm" data-ev-alarm aria-label="Reminder for ${name}">${ALARMS.map(([v, l]) => `<option value="${v}"${c.alarm === v ? " selected" : ""}>${wide.matches ? l : l.replace("minutes", "min")}</option>`).join("")}</select>` : "") + "</div>" +
      (e.key === "dhuhr" && c.on ? `<div class="sub"><label class="ck"><input type="checkbox" id="jumuah" data-id="jumuah"${S.jumuah ? " checked" : ""}><span>\u201cJumu\u2019ah\u201d on Fridays</span></label></div>` : "");
  }).join("");
  refill($("evList"), html, "data-id");
  for (const a of $$("[data-ev-title]")) {
    if (a !== document.activeElement) a.value = C.eventTitle(S, a.closest("[data-ev]").dataset.ev);
    grow(a);
  }
}
// A long name wraps to another line rather than being cut off.
function grow(a) {
  a.style.setProperty("height", "auto");
  if (a.scrollHeight) a.style.setProperty("height", a.scrollHeight + 2 + "px");
}

function fileName(ext) {
  const slug = (S.place.name || "prayer-times").toLowerCase().normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "");
  return `prayer-times-${slug}-${S.range.start}-to-${S.range.end}.${ext}`;
}
function saveFile(data, type, ext) {
  const blob = new Blob([data], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName(ext);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  say("Saved " + a.download);
}
// Shows a button as busy, with its width held, while a year of days is worked out.
function busy(b, label, work) {
  const text = b.textContent;
  b.style.setProperty("width", b.offsetWidth + "px");
  b.setAttribute("aria-busy", "true");
  b.textContent = label;
  setTimeout(() => {
    try { work(); } finally { b.textContent = text; b.removeAttribute("aria-busy"); b.style.removeProperty("width"); }
  }, 30);
}

// ── print ────────────────────────────────────────────────────────────────────
function pdfOptions() { return { ...S.pdf, now: today() }; }
function drawPrint() {
  const ready = !blocked().any;
  $("btnPdf").disabled = !ready;
  $("pdfWhy").textContent = whyNot();
  const extra = [["hijri", "Hijri dates"], ...C.EXTRA_COLUMNS.map((x) => [x.key, x.label])].filter(([k]) => k !== "hijri" || C.hijri("2027-01-01"));
  refill($("pdfCols"), extra.map(([k, l]) => `<label class="ck"><input type="checkbox" data-pdf-col="${k}"${(k === "hijri" ? S.pdf.hijri : S.pdf.extras[k]) ? " checked" : ""}><span>${esc(l)}</span></label>`).join(""), "data-pdf-col");
  setRadio("pdfPaper", S.pdf.paper);
  $("pdfMonthPages").checked = S.pdf.monthPages;
  $("monthPagesF").hidden = S.range.start.slice(0, 7) === S.range.end.slice(0, 7);
  if (!ready) $("sheets").innerHTML = "";
  else once("sheets", "", () => { $("sheets").innerHTML = timetableSheets(S, theDays(), pdfOptions()).join(""); return true; });
}

// ── setup ────────────────────────────────────────────────────────────────────
// Every number that's set with a minus and a plus: its limits, step and unit.
const STEPS = {
  fajrAngle: [1, 30, 0.5, "°"], ishaAngle: [1, 30, 0.5, "°"], maghribAngle: [0, 20, 0.5, "°"],
  ishaMinutes: [0, 300, 1, "min"], ishaRamadan: [0, 300, 1, "min"], maghribMinutes: [0, 60, 1, "min"], dhuhrMinutes: [0, 30, 1, "min"],
  mkSunrise: [0, 60, 1, "min"], mkZawal: [0, 60, 1, "min"], mkSunset: [0, 60, 1, "min"], startMinutes: [1, 240, 1, "min"],
};
for (const [k] of C.ADJUST) STEPS["adjust-" + k] = [-60, 60, 1, "min"];
const METHOD_FIELDS = ["fajrAngle", "ishaAngle", "ishaMinutes", "ishaRamadan", "maghribMinutes", "maghribAngle", "ishaMode", "maghribMode"];
const getNum = (k) => (k.startsWith("adjust-") ? S.adjust[k.slice(7)] : S[k]);
function setNum(k, v) {
  if (k.startsWith("adjust-")) S.adjust[k.slice(7)] = v; else S[k] = v;
  if (METHOD_FIELDS.includes(k)) S.method = C.matchMethod(S);
}
function numText(k, v) {
  const unit = STEPS[k][3];
  if (k === "ishaRamadan" && !v) return "Same";
  const sign = k.startsWith("adjust-") && v > 0 ? "+" : "";
  return unit === "°" ? `${v}°` : `${sign}${v}\u00a0${unit}`.replace("-", "\u2212");
}
function buildStep(el) {
  const k = el.dataset.step, label = el.dataset.label, [lo, hi] = STEPS[k];
  el.id = "f-" + k;
  el.innerHTML = `<span id="l-${k}">${label}</span><div class="step"><button type="button" data-by="-1" tabindex="-1" aria-label="${label}, less">\u2212</button><input id="${k}" role="spinbutton" inputmode="${lo < 0 ? "text" : "decimal"}" autocomplete="off" aria-labelledby="l-${k}" aria-describedby="e-${k}" aria-valuemin="${lo}" aria-valuemax="${hi}"><button type="button" data-by="1" tabindex="-1" aria-label="${label}, more">+</button></div><p class="err" id="e-${k}" aria-live="polite"></p>`;
}
function showStep(k) {
  const i = $(k), v = getNum(k), [lo, hi] = STEPS[k];
  const bad = !(v >= lo && v <= hi); // an older save could hold anything
  if (i !== document.activeElement) i.value = numText(k, v);
  i.setAttribute("aria-valuenow", v);
  i.setAttribute("aria-valuetext", numText(k, v));
  const [less, more] = $$("button", i.parentNode);
  less.disabled = v <= lo;
  more.disabled = v >= hi;
  if (bad || i !== document.activeElement) stepError(i, bad ? limits(k) : i._kept || "");
}
const limits = (k) => { const [lo, hi, , u] = STEPS[k], m = (x) => String(x).replace("-", "\u2212"); return `Use ${m(lo)} to ${m(hi)}${u === "°" ? "°" : " minutes"}.`; };
function stepError(i, text) {
  $("e-" + i.id).textContent = text;
  i.setAttribute("aria-invalid", String(!!text));
  i.parentNode.classList.toggle("bad", !!text);
}
// Typed text in one of them: kept only when it's a number within the limits.
function readStep(i) {
  const k = i.id, [lo, hi] = STEPS[k], t = i.value.replace(/[\u2212\u2013]/g, "-").replace(",", ".").trim();
  if (k === "ishaRamadan" && /^(same)?$/i.test(t)) { i._kept = ""; stepError(i, ""); setNum(k, 0); return true; }
  const m = /^([+-]?\d+(?:\.\d+)?)\s*(?:°|min|minutes)?$/i.exec(t), v = m ? +m[1] : NaN;
  const whole = STEPS[k][3] === "°" ? +v.toFixed(2) : Math.round(v);
  if (!(whole >= lo && whole <= hi)) { stepError(i, limits(k)); return false; }
  i._kept = "";
  stepError(i, "");
  setNum(k, whole);
  return true;
}
function nudge(k, by) {
  const [lo, hi, inc] = STEPS[k], v = getNum(k), i = $(k);
  const next = Math.min(hi, Math.max(lo, +(v + by * inc).toFixed(2)));
  i._kept = "";
  setNum(k, next);
  i.value = i === document.activeElement ? String(next) : numText(k, next);
  stepError(i, "");
  changed();
}

const RADIOS = { ishaMode: 1, maghribMode: 1, asr: 1, dhuhrEnd: 1, asrEnd: 1, highLat: 1, night: 1, ishaEnd: 1, mkZawalMode: 1, clock: 1, length: 1, rounding: 1 };
const CHECKS = ["asrSplit", "busy", "withLocation", "withTimes", "hijri"];
function setRadio(name, v) { $$(`input[name="${name}"]`).forEach((r) => { r.checked = r.value === v; }); }

let zones = null;
function fillZones() {
  if (!zones) {
    zones = [];
    try { zones = Intl.supportedValuesOf("timeZone"); } catch (e) {}
    for (const z of [BROWSER_TZ, "UTC", ...CITIES.map((c) => c[4])]) if (!zones.includes(z)) zones.push(z);
    zones.sort();
    const html = '<option value="" disabled></option>' + zones.map((z) => `<option value="${esc(z)}">${esc(z.replace(/_/g, " "))}</option>`).join("");
    $$("[data-zone]").forEach((x) => { x.innerHTML = html; });
  }
  $$("[data-zone]").forEach((x) => {
    // a saved zone that this browser doesn't list still shows as itself
    if (S.place.tz && !zones.includes(S.place.tz) && ![...x.options].some((o) => o.value === S.place.tz)) x.add(new Option(S.place.tz, S.place.tz));
    x.value = S.place.tz;
  });
}

// Puts the settings into the controls, except the one being typed in.
function fill() {
  const on = document.activeElement;
  Object.keys(STEPS).forEach(showStep);
  for (const k in RADIOS) setRadio(k, k === "asr" && !S.setup.asr ? "" : S[k]);
  for (const k of CHECKS) $(k).checked = S[k];
  if (on !== $("calName")) $("calName").value = S.calName;
  $("f-ishaAngle").hidden = S.ishaMode !== "angle";
  $("f-ishaMinutes").hidden = $("f-ishaRamadan").hidden = S.ishaMode !== "minutes";
  $("f-maghribMinutes").hidden = S.maghribMode !== "minutes";
  $("f-maghribAngle").hidden = S.maghribMode !== "angle";
  $("f-mkZawal").hidden = S.mkZawalMode !== "minutes";
  $("f-startMinutes").hidden = S.length !== "start";
  $("bothOpts").hidden = S.asr !== "both" || !S.setup.asr;
}

const cityOf = (p) => CITIES.find((c) => cityLabel(c) === p.name);
const changedBy = (s) => `${C.methodName(s)}${C.movedByHand(s) ? ", changed by hand" : ""}`;
function answers() {
  const t = today(), names = { 30: "Next 30 days", 90: "Next 3 months", 12: "12 months", year: "Rest of this year", ramadan: ramadanName() };
  return {
    place: placed() ? S.place.name : "",
    method: S.setup.method ? changedBy(S) : "",
    asr: S.setup.asr ? { shafii: "Mithl", hanafi: "Mithlain", both: "Mithl and Mithlain" }[S.asr] || "" : "",
    dates: C.problems(S).range || names[S.range.preset] || T.rangeText(S.range.start, S.range.end, t),
  };
}
function ramadanName() {
  const r = C.nextRamadan(today());
  return r ? `Ramadan ${C.hijri(r.end).year}` : "Ramadan";
}
// Why the next question has to wait, or "".
function waiting(q) {
  const p = C.problems(S);
  if (q === "place") return p.place ? "Choose a place" : p.tz ? "Choose the time zone" : "";
  if (q === "method") return S.setup.method ? (p.fajrAngle || p.ishaAngle || p.maghribAngle || p.ishaMinutes ? "Check the angles" : "") : "Choose a method";
  if (q === "asr") return S.setup.asr ? "" : "Choose an Asr";
  return p.range ? "Choose the dates" : "";
}

function drawSetup() {
  const isNew = fresh();
  if (isNew && !QUESTIONS.includes(ui.q)) ui.q = "place";
  const q = ui.q || (wide.matches ? "place" : null), a = answers();
  if (isNew) ui.reached = Math.max(ui.reached, QUESTIONS.indexOf(q));
  for (const el of $$("#view-setup .q[data-q]")) {
    const k = el.dataset.q, n = QUESTIONS.indexOf(k), b = $("q-" + k), open = k === q;
    el.hidden = isNew && n < 0;
    b.setAttribute("aria-expanded", String(open));
    b.disabled = isNew && n > ui.reached;
    $("pane-" + k).hidden = !open;
    if (n < 0) continue;
    $("ans-" + k).textContent = b.disabled ? "" : T.typographic(a[k]);
    const go = $$(".go", el)[0], next = $$("[data-next]", el)[0], why = waiting(k);
    go.hidden = !isNew;
    next.disabled = !!why;
    next.textContent = why || (k === "dates" ? "See today\u2019s times" : "Next");
  }
  $("btnReset").firstChild.textContent = ui.undo ? "Undo the reset" : "Reset to defaults";
  fill();
  ({ place: drawPlace, method: drawMethod, asr: drawAsr, dates: drawDates, night: drawNight })[q]?.();
  if (q === "clock") $("hijriF").hidden = !C.hijri("2027-01-01");
}

function drawPlace() {
  const p = S.place, on = document.activeElement, city = cityOf(p), probs = C.problems(S);
  const ask = placed() && !p.tz;
  if (on !== $("city") && !$("city").dataset.kept) $("city").value = city ? p.name : "";
  if (on !== $("lat") && on !== $("lon") && !coordsBad) {
    $("lat").value = p.lat === null ? "" : p.lat;
    $("lon").value = p.lon === null ? "" : p.lon;
  }
  if (on !== $("elev")) { $("elev").value = p.elevation || 0; $("elevErr").textContent = $("elev")._kept || ""; $("elev").setAttribute("aria-invalid", String(!!$("elev")._kept)); }
  fillZones();
  $$("#pane-place > [data-zone-ask]")[0].hidden = !ask;
  $("tzField").hidden = ask;
  $("tzErr").textContent = ask ? "" : probs.tz || zoneMismatch();
  $("tzNote").textContent = zoneFrom && p.tz ? `The time zone of ${zoneFrom}, the nearest listed city.` : "";
  // shut, the fold says only what isn't the city's own, or is a guess to check
  const far = { seventh: "One-seventh of the night", middle: "Middle of the night", none: "Fajr and Isha left out" }[S.highLat];
  $("coordSum").textContent = [placed() && p.tz && (!city || city[4] !== p.tz) && p.tz.replace(/_/g, " "), p.elevation && `${p.elevation} m`, far].filter(Boolean).join(", ");
}

// Each method's Fajr and Isha today, with everything else as it's set.
function methodTimes() {
  return once("methods", today(), () => {
    const d = today(), out = {};
    for (const k of [...Object.keys(C.METHODS), "custom"]) {
      const s = { ...S, adjust: { ...S.adjust } };
      if (k !== "custom") C.applyMethod(s, k);
      const t = C.dayTimes(d, s), at = (key) => (t.polar ? NaN : C.columnTime(t, { key, how: "ceil" }, s));
      out[k] = { fajr: at("fajr"), isha: at("isha") };
    }
    return out;
  });
}
// A time copied from a mosque's timetable, as minutes on a 12-hour dial: null when it can't be read.
function readClock(text) {
  const m = /^(\d{1,2})[:.](\d\d)\s*([ap]\.?m\.?)?$/i.exec(text.trim());
  return m && +m[1] < 24 && +m[2] < 60 ? (+m[1] % 12) * 60 + +m[2] : null;
}
function fits(min, t) {
  if (min === null || isNaN(t)) return false;
  const at = (((t + C.zoneOffset(t, S.place.tz)) / 60000) % 720 + 720) % 720, off = Math.abs(at - min);
  return Math.min(off, 720 - off) <= 2;
}
function drawMethod() {
  const probs = C.problems(S), ok = !probs.place && !probs.tz, chosen = S.setup.method ? C.methodKey(S) : "";
  const times = ok ? methodTimes() : {}, a = $("mineFajr"), b = $("mineIsha"), mf = readClock(a.value), mi = readClock(b.value);
  const keys = Object.keys(C.METHODS);
  const label = (name, key) => { const hs = new Set(keys.map((k) => times[k] && C.clockParts(times[k][key], S.place.tz, S.clock !== "24").half)); return hs.size === 1 && [...hs][0] ? `${name}, ${[...hs][0]}` : name; };
  $("mineFajrL").textContent = label("Fajr", "fajr");
  $("mineIshaL").textContent = label("Isha", "isha");
  const hit = (k, key, m) => ok && fits(m, times[k][key]);
  const cell = (k, key, m) => { if (!ok || isNaN(times[k][key])) return '<span class="t"></span>'; const yes = hit(k, key, m); return `<span class="t${yes ? " hit" : ""}">${C.clockParts(times[k][key], S.place.tz, S.clock !== "24").time}${yes ? '<span class="vh"> fits</span>' : ""}</span>`; };
  refill($("methods"), `<div class="r hd" aria-hidden="true"><span></span><span>${ok ? "Today\u2019s times" : ""}</span><span class="t">${ok ? "Fajr" : ""}</span><span class="t">${ok ? "Isha" : ""}</span></div>` + [...keys, "custom"].map((k) => {
    const sel = k === chosen, own = k === "custom" && !sel;
    return `<label class="r num${sel ? " sel" : ""}"><input class="rad" type="radio" name="method" value="${k}"${sel ? " checked" : ""}><span class="n">${esc(k === "custom" ? "Custom" : C.METHODS[k].label)}${sel ? `<small>${esc(C.methodNumbers(S))}${C.movedByHand(S) ? ", changed by hand" : ""}</small>` : ""}</span>${own ? "<span></span><span></span>" : cell(k, "fajr", mf) + cell(k, "isha", mi)}</label>`;
  }).join(""), "value");
  // what the typed times fit
  const bad = (i, m) => i.value.trim() && m === null && i !== document.activeElement;
  a.setAttribute("aria-invalid", String(!!bad(a, mf)));
  b.setAttribute("aria-invalid", String(!!bad(b, mi)));
  const both = mf !== null && mi !== null ? keys.filter((k) => hit(k, "fajr", mf) && hit(k, "isha", mi)) : null;
  const msg = bad(a, mf) || bad(b, mi) ? "Write it like 6:25." : !both ? "" : both.length ? `Both fit ${T.listOf(both.map((k) => C.METHODS[k].label))}.` : fresh() ? "No method fits both. Choose the nearest. You can move its times by minutes later, in Setup." : "No method fits both. You can move a time by minutes below.";
  if ($("mineMsg").textContent !== msg) $("mineMsg").textContent = msg;
  // the folds come after the first run, except that Custom is nothing without its angles
  $("methodFolds").hidden = fresh() && chosen !== "custom";
  $("adjustDisc").hidden = fresh();
  $("adjustSum").textContent = C.ADJUST.filter(([k]) => S.adjust[k]).map(([k, l]) => `${l} ${numText("adjust-" + k, S.adjust[k])}`).join(", ");
}
function drawAsr() {
  const probs = C.problems(S), t = !probs.place && !probs.tz ? C.dayTimes(today(), S) : { polar: true };
  const at = (key) => (t.polar || isNaN(t[key]) ? "" : ", " + T.time(C.columnTime(t, { key, how: "ceil" }, S), S));
  $("asr1At").textContent = "Mithl" + at("asr1");
  $("asr2At").textContent = "Mithlain" + at("asr2");
}
function drawNight() {
  const v = blocked().day ? { polar: true } : theDay(today()), t = v.polar ? {} : v.t;
  const at = (ms, how) => (ms === undefined || isNaN(ms) ? "" : ", " + T.time(C.columnTime({ x: ms }, { key: "x", how }, S), S));
  $("endMidnight").textContent = "Midnight" + at(t.midnight, "floor");
  $("endThird").textContent = "Last third" + at(t.third, "floor");
  $("endFajr").textContent = "Fajr" + at(t.nextFajr, "floor");
}
function drawDates() {
  const on = document.activeElement, bad = C.problems(S).range || "", ram = C.nextRamadan(today());
  const same = (r) => r && r.start === S.range.start && r.end === S.range.end;
  const named = C.MOVING.includes(S.range.preset) ? S.range.preset : same(ram) ? "ramadan" : same(C.presetRange("year", today())) ? "year" : "";
  setRadio("preset", named);
  $("ramadanName").textContent = ramadanName();
  $("ramadanName").parentNode.hidden = !ram;
  $("ramadanNote").hidden = named !== "ramadan";
  if (on !== $("dStart")) $("dStart").value = S.range.start;
  if (on !== $("dEnd")) $("dEnd").value = S.range.end;
  $("rangeErr").textContent = bad;
  $("dStart").setAttribute("aria-invalid", String(!!bad));
  $("dEnd").setAttribute("aria-invalid", String(!!bad));
}

// ── a place ──────────────────────────────────────────────────────────────────
const NEAR = 50; // km: closer than this, a place keeps the last one's time zone and elevation
let zoneFrom = ""; // the listed city typed coordinates took their time zone from
let zoneChosen = false; // the time zone was chosen before there was a place
let coordsBad = false; // the coordinate fields hold something that isn't a place
const coordName = (lat, lon) => `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? "W" : "E"}`;
const isNear = (p, lat, lon) => p.lat !== null && p.lon !== null && C.distance(p.lat, p.lon, lat, lon) < NEAR;
// The list's nearest city within some distance: 25 km for naming a located place.
function nearest(lat, lon, km = 25) {
  let best = null, bd = km;
  for (const c of CITIES) {
    const d = C.distance(lat, lon, c[2], c[3]);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
// Every place goes through here. Elevation belongs to the place it was given for.
function setPlace(name, lat, lon, tz, from = "") {
  $("elev")._kept = "";
  S.place = { name, lat, lon, tz, elevation: isNear(S.place, lat, lon) ? S.place.elevation || 0 : 0 };
  zoneFrom = from;
  coordsBad = false;
  $("coordErr").textContent = "";
  for (const i of [$("lat"), $("lon")]) i.setAttribute("aria-invalid", "false");
  $$("[data-city]").forEach((b) => b._clear());
  moveRange(S);
  changed();
}
// On a first visit, a place leads to the next question.
function onward() {
  if (!fresh() || ui.view !== "first") return;
  ui.q = S.place.tz ? "method" : "place";
  ui.reached = Math.max(ui.reached, QUESTIONS.indexOf(ui.q));
  go("setup", () => $("q-" + ui.q).focus({ preventScroll: true }));
}

// Coordinates: one field each, or a pair pasted into either. Nothing is used until both are
// whole, so the old place stays in use, never half of it.
function readCoords() {
  const a = C.parseCoords($("lat").value), b = C.parseCoords($("lon").value), pair = [a, b].find((c) => c && c.lat !== undefined);
  const fail = (text) => {
    coordsBad = true;
    $("coordErr").textContent = text;
    $("lat").setAttribute("aria-invalid", String(!pair && (!a || !!a.error || Math.abs(a.value) > 90)));
    $("lon").setAttribute("aria-invalid", String(!pair && (!b || !!b.error)));
  };
  if (!a && !b) { if (placed()) fail("Enter a latitude and a longitude."); return; }
  if ((a && a.error) || (b && b.error && !(a && a.lat !== undefined))) return fail("Those coordinates can\u2019t be read. Write them like 43.9455, -78.8968, with a point for decimals.");
  if (!pair && !(a && b)) return fail("Enter a latitude and a longitude.");
  const lat = pair ? pair.lat : a.value, lon = pair ? pair.lon : b.value;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return fail("Latitude runs from \u221290 to 90 and longitude from \u2212180 to 180.");
  if (lat === S.place.lat && lon === S.place.lon) { coordsBad = false; $("coordErr").textContent = ""; $("lat").setAttribute("aria-invalid", "false"); $("lon").setAttribute("aria-invalid", "false"); drawPlace(); return; }
  const near = nearest(lat, lon, NEAR);
  const keep = S.place.tz && (isNear(S.place, lat, lon) || (zoneChosen && !placed()));
  setPlace(coordName(lat, lon), lat, lon, keep ? S.place.tz : near ? near[4] : "", keep || !near ? "" : cityLabel(near)); // none: asked for, as the device's could be hours out
}
function setZone(tz) {
  zoneFrom = "";
  zoneChosen = true;
  S.place.tz = tz;
  moveRange(S);
  changed();
}

function locate(b) {
  const box = ui.view === "first" ? $("firstCityMsg") : $("cityMsg");
  const fail = () => { box.textContent = "The browser didn\u2019t share a location. Pick a city or enter coordinates."; };
  if (!navigator.geolocation) return fail();
  const all = $$("[data-locate]"), text = b.textContent;
  const done = () => all.forEach((x) => { x.textContent = text; x.removeAttribute("aria-busy"); x.style.removeProperty("width"); });
  if (b.getAttribute("aria-busy")) return;
  box.textContent = "";
  all.forEach((x) => { if (x.offsetWidth) x.style.setProperty("width", x.offsetWidth + "px"); x.textContent = "Finding you"; x.setAttribute("aria-busy", "true"); });
  navigator.geolocation.getCurrentPosition((pos) => {
    done();
    const lat = +pos.coords.latitude.toFixed(4), lon = +pos.coords.longitude.toFixed(4), near = nearest(lat, lon);
    setPlace(near ? `Near ${cityLabel(near)}` : coordName(lat, lon), lat, lon, BROWSER_TZ);
    onward();
  }, () => { done(); fail(); }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
}

// A city field with its list. Nothing is picked until it's clear which city is meant.
function cityBox(box) {
  const input = $$("input", box)[0], list = $$("ul", box)[0], msg = $$(".err", box)[0];
  let at = -1, found = [];
  const close = () => { list.hidden = true; list.innerHTML = ""; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); at = -1; };
  const warn = (t) => { msg.textContent = t; input.setAttribute("aria-invalid", String(!!t)); };
  const show = (cities) => {
    found = cities;
    at = -1;
    input.removeAttribute("aria-activedescendant");
    if (!cities.length) return close();
    list.innerHTML = cities.map((c, i) => `<li role="option" id="${list.id}-${i}" data-i="${i}" aria-selected="false">${esc(cityLabel(c))}</li>`).join("");
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute("aria-expanded", "true");
  };
  const move = (i) => {
    at = (i + found.length) % found.length;
    [...list.children].forEach((li, n) => li.setAttribute("aria-selected", String(n === at)));
    input.setAttribute("aria-activedescendant", `${list.id}-${at}`);
    list.children[at].scrollIntoView({ block: "nearest" });
  };
  const plain = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const like = (q) => {
    const all = CITIES.filter((c) => plain(cityLabel(c)).includes(q));
    return [...all.filter((c) => plain(c[0]).startsWith(q)), ...all.filter((c) => !plain(c[0]).startsWith(q))];
  };
  const choose = (c) => { input.value = cityLabel(c); close(); setPlace(cityLabel(c), c[2], c[3], c[4]); onward(); };
  // part of a name is enough only when one city fits it
  const settle = (leaving) => {
    const q = plain(input.value.trim());
    if (!q) return;
    if (placed() && q === plain(S.place.name)) return close();
    const exact = CITIES.find((c) => plain(cityLabel(c)) === q), named = CITIES.filter((c) => plain(c[0]) === q);
    const fit = exact ? [exact] : named.length ? named : CITIES.filter((c) => plain(cityLabel(c)).startsWith(q));
    if (fit.length === 1) return choose(fit[0]);
    if (leaving) { close(); if (placed()) { warn(""); delete input.dataset.kept; if (ui.view === "setup") drawPlace(); } return; }
    if (fit.length) { warn("Which one?"); show(fit); return; }
    warn("No listed city matches. Enter coordinates instead.");
    close();
  };
  box._clear = () => { warn(""); close(); delete input.dataset.kept; };
  input.addEventListener("input", () => { input.dataset.kept = "1"; warn(""); const q = plain(input.value.trim()); show(q ? like(q) : []); });
  input.addEventListener("focus", () => input.select());
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.hidden) show(input.value.trim() && !(placed() && input.value === S.place.name) ? like(plain(input.value.trim())) : CITIES);
      if (found.length) move(e.key === "ArrowDown" ? at + 1 : at < 0 ? found.length - 1 : at - 1);
    } else if (e.key === "Enter") { e.preventDefault(); if (at >= 0 && !list.hidden) choose(found[at]); else settle(false); }
    else if (e.key === "Escape" && !list.hidden) { e.preventDefault(); close(); }
  });
  list.addEventListener("pointerdown", (e) => e.preventDefault()); // the field keeps the focus
  list.addEventListener("mousedown", (e) => e.preventDefault());
  list.addEventListener("click", (e) => { const li = e.target.closest("li"); if (li) choose(found[+li.dataset.i]); });
  input.addEventListener("blur", () => settle(true));
}

// ── wiring ───────────────────────────────────────────────────────────────────
function reset() {
  if (ui.undo) {
    S = ui.undo;
    ui.undo = null;
    ui.setupFirst = false;
    moveRange(S);
    say("Your settings are back.");
  } else {
    ui.undo = S;
    try { localStorage.removeItem(KEY); } catch (e) {}
    S = load();
    ui.q = "place";
    ui.reached = 0;
    ui.setupFirst = true;
    say("Settings reset.");
  }
  zoneFrom = "";
  zoneChosen = coordsBad = false;
  $("mineFajr").value = $("mineIsha").value = "";
  $$("[data-city]").forEach((b) => b._clear());
  $$(".step input, #elev").forEach((i) => { i._kept = ""; });
  ui.day = ui.pick = null;
  changed();
  $("btnReset").focus({ preventScroll: true });
}

function choseRadio(r) {
  const k = r.name, v = r.value;
  if (k === "method") {
    S.setup.method = true;
    if (v === "custom") { S.method = "custom"; $("angleDisc").open = true; } else C.applyMethod(S, v);
  } else if (k === "preset") { const r0 = C.presetRange(v, today()); if (r0) S.range = { ...r0, preset: v }; }
  else if (k === "pdfPaper") S.pdf.paper = v;
  else if (k in RADIOS) {
    S[k] = v;
    if (k === "asr") S.setup.asr = true;
    if (METHOD_FIELDS.includes(k)) S.method = C.matchMethod(S);
  } else return;
  changed();
}

function wire() {
  addEventListener("hashchange", route);
  $$(".skip")[0].addEventListener("click", (e) => { e.preventDefault(); $("main").focus(); });
  $$("[data-city]").forEach(cityBox);

  // light and dark
  const P = window.PrayerTheme, scheme = () => { const dark = P.scheme() === "dark"; $("scheme").setAttribute("aria-checked", String(dark)); $("schemeName").textContent = dark ? "Dark" : "Light"; };
  P.onChange(scheme);
  scheme();
  $("scheme").addEventListener("click", () => P.set(P.scheme() === "dark" ? "light" : "dark"));

  document.addEventListener("click", (e) => {
    const on = (sel) => e.target.closest(sel);
    let b;
    if ((b = on("#nav a, .brand")) && b.hash === location.hash) { route(); scrollTo(0, 0); } // already here: back to the top
    if ((b = on("[data-locate]"))) return locate(b);
    if ((b = on("[data-setup]"))) return openSetup(b.dataset.setup, b.dataset.open, b.dataset.focus);
    if ((b = on("[data-pick]"))) { pick(b.dataset.pick); if (e.detail && $("lit").getBoundingClientRect().top < 0) toPanel(); return; }
    if ((b = on("[data-by]"))) return nudge(b.closest("[data-step]").dataset.step, +b.dataset.by);
    if ((b = on("[data-range]"))) {
      const k = b.dataset.range;
      S.range = k ? { ...C.presetRange(k, today()), preset: k } : { ...S.range, preset: "" };
      ui.month = "";
      changed();
      return $("monthTitle").scrollIntoView({ block: "nearest" });
    }
    if ((b = on("[data-q] h2 button"))) { const q = b.id.slice(2); ui.q = ui.q === q && !wide.matches && !fresh() ? null : q; render(); b.scrollIntoView({ block: "nearest" }); return; }
    if ((b = on("[data-next]"))) {
      const i = QUESTIONS.indexOf(b.dataset.next);
      if (i < 3) { ui.q = QUESTIONS[i + 1]; render(); $("q-" + ui.q).focus({ preventScroll: true }); $("q-" + ui.q).scrollIntoView({ block: "nearest" }); return; }
      S.setup.done = true;
      ui.undo = null;
      save();
      version++;
      return go("times", () => $("main").focus({ preventScroll: true }));
    }
    if ((b = on("#times tr[data-date], #times tr[data-row]"))) { toDay(b.dataset.date || b.dataset.row); toPanel(); }
  });
  $("btnReset").addEventListener("click", reset);
  $("toCoords").addEventListener("click", () => { ui.setupFirst = true; openSetup("place", "coordDisc", "lat"); });
  $("fixGo").addEventListener("click", () => {
    const k = blocked().day.key, pane = /^(fajr|isha|maghrib|adjust)/.test(k) ? ["method", k === "adjust" ? "adjustDisc" : "angleDisc"] : k === "dhuhrMinutes" ? ["asr", "asrDisc"] : /^mk/.test(k) ? ["makrooh"] : ["place", "coordDisc"];
    if (k === "startMinutes") { $("fileDisc").open = true; go("file"); } else openSetup(...pane);
  });

  // the day
  $("btnToday").addEventListener("click", () => { toDay(homeDay()); ui.month = ""; drawTimes(); $(($("dNext").disabled) ? "dPrev" : "dNext").focus({ preventScroll: true }); });
  for (const [id, n, other] of [["dPrev", -1, "dNext"], ["dNext", 1, "dPrev"]]) $(id).addEventListener("click", () => { step(n); if ($(id).disabled) $(other).focus({ preventScroll: true }); });
  $("btnNow").addEventListener("click", () => { ui.pick = null; drawTimes(true); const on = $$('#windows [aria-pressed="true"]')[0] || $$("#windows button")[0]; if (on) on.focus({ preventScroll: true }); });
  $("cast").addEventListener("click", (e) => {
    const svg = $("cast"), r = svg.getBoundingClientRect(), d = ui.day || homeDay(), v = theDay(d);
    if (!svg._at || !v.windows.length) return;
    const t = svg._at(((e.clientX - r.left) / r.width) * svg.clientWidth);
    const far = (w) => (t < w.start ? w.start - t : t > w.end ? t - w.end : -1 / (w.end - w.start)); // inside two at once: the shorter
    pick(v.windows.reduce((a, w) => (far(w) < far(a) ? w : a)).key);
  });
  const shiftMonth = (n) => { const m = $("monthPick"), i = m.selectedIndex + n; if (i < 0 || i >= m.options.length) return; ui.month = m.options[i].value; drawTimes(); };
  for (const [id, n, other] of [["mPrev", -1, "mNext"], ["mNext", 1, "mPrev"]]) $(id).addEventListener("click", () => { shiftMonth(n); if ($(id).disabled) $(other).focus({ preventScroll: true }); });
  $("monthPick").addEventListener("change", (e) => { ui.month = e.target.value; drawTimes(); });
  document.addEventListener("keydown", (e) => {
    if (ui.view !== "times" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const tr = e.target.closest && e.target.closest("#times tr[data-date]");
    if (tr) {
      const days = theDays().days, a = days[0].date, z = days[days.length - 1].date;
      const by = { ArrowUp: -1, ArrowDown: 1, PageUp: -7, PageDown: 7 }[e.key];
      const to = e.key === "Home" ? a : e.key === "End" ? z : by ? C.addDays(tr.dataset.date, by) : e.key === "Enter" || e.key === " " ? tr.dataset.date : "";
      if (!to) return;
      e.preventDefault();
      toDay(to < a ? a : to > z ? z : to, { focus: true });
      return;
    }
    if (e.target.closest && e.target.closest("input, select, textarea")) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1); }
  });

  // every other control
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.type === "radio") return choseRadio(t);
    if (t.hasAttribute("data-zone")) return setZone(t.value);
    if (t.type === "checkbox") {
      if (CHECKS.includes(t.id) || t.id === "jumuah") S[t.id] = t.checked;
      else if (t.id === "pdfMonthPages") S.pdf.monthPages = t.checked;
      else if (t.dataset.pdfCol === "hijri") S.pdf.hijri = t.checked;
      else if (t.dataset.pdfCol) S.pdf.extras[t.dataset.pdfCol] = t.checked;
      else if (t.hasAttribute("data-ev-on")) S.events[t.closest("[data-ev]").dataset.ev].on = t.checked;
      else return;
      changed();
    } else if (t.hasAttribute("data-ev-alarm")) { S.events[t.closest("[data-ev]").dataset.ev].alarm = t.value; changed(); }
  });
  let typing = 0;
  document.addEventListener("input", (e) => {
    const t = e.target, later = () => { clearTimeout(typing); typing = setTimeout(changed, 150); };
    if (t.matches(".step input")) { if (readStep(t)) later(); }
    else if (t.id === "dStart" || t.id === "dEnd") { S.range = { start: $("dStart").value, end: $("dEnd").value, preset: "" }; later(); }
    else if (t.id === "calName") { S.calName = t.value; later(); }
    else if (t.id === "mineFajr" || t.id === "mineIsha") drawMethod();
    else if (t.id === "elev") {
      const v = t.value.trim() === "" ? 0 : +t.value, ok = v >= 0 && v <= 9000;
      t._kept = ok ? "" : `Use 0 to 9000 metres. It\u2019s still ${S.place.elevation || 0}.`;
      $("elevErr").textContent = ok ? "" : "Use 0 to 9000 metres.";
      t.setAttribute("aria-invalid", String(!ok));
      if (ok && placed()) { S.place.elevation = v; later(); }
    } else if (t.hasAttribute("data-ev-title")) {
      if (/\n/.test(t.value)) t.value = t.value.replace(/\s*\n\s*/g, " ");
      S.events[t.closest("[data-ev]").dataset.ev].title = t.value;
      grow(t);
      later();
    } else if ((t.id === "lat" || t.id === "lon") && (C.parseCoords(t.value) || {}).lat !== undefined) { clearTimeout(typing); typing = setTimeout(readCoords, 600); }
  });
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (t.matches(".step input")) { t.value = String(getNum(t.id)); t.select(); }
    if (t.matches("#times tr[data-date]:focus-visible")) showRow(t);
    // the time left, for a screen reader: as of now
    const l = $("lit");
    if (ui.view === "times" && l._count && $("countSay")) $("countSay").textContent = l._count(Date.now());
  });
  document.addEventListener("focusout", (e) => {
    const t = e.target;
    if (t.matches(".step input")) {
      // what can't be used isn't left in the box as if it were
      const ok = readStep(t);
      t._kept = ok ? "" : `${limits(t.id)} It\u2019s still ${numText(t.id, getNum(t.id))}.`;
      setTimeout(() => showStep(t.id), 0);
    } else if (t.id === "lat" || t.id === "lon") {
      // moving on to the other half waits for it, unless this field already holds the pair
      const to = e.relatedTarget && e.relatedTarget.id, pair = (C.parseCoords(t.value) || {}).lat !== undefined;
      if (pair || (to !== "lat" && to !== "lon")) { clearTimeout(typing); readCoords(); }
    }
    else if (t.hasAttribute("data-ev-title")) { const k = t.closest("[data-ev]").dataset.ev; if (!t.value.trim()) S.events[k].title = C.EVENT[k].title; clearTimeout(typing); setTimeout(changed, 0); }
    else if (["mineFajr", "mineIsha"].includes(t.id)) setTimeout(drawMethod, 0);
    else if (["dStart", "dEnd", "elev", "calName"].includes(t.id)) { clearTimeout(typing); setTimeout(changed, 0); }
  });
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t.matches && t.matches(".step input") && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); nudge(t.id, e.key === "ArrowUp" ? 1 : -1); }
    else if (e.key === "Enter" && (t.id === "lat" || t.id === "lon")) readCoords();
    else if (e.key === "Enter" && t.hasAttribute && t.hasAttribute("data-ev-title")) e.preventDefault();
  });

  // the files
  $("btnDownload").addEventListener("click", (e) => busy(e.currentTarget, "Making the file", () => {
    saveFile(C.makeIcs(S, C.events(S, theDays())), "text/calendar;charset=utf-8", "ics");
    $("steps").open = true;
  }));
  $("btnPdf").addEventListener("click", (e) => busy(e.currentTarget, "Making the file", () => saveFile(timetablePdf(S, theDays(), pdfOptions()), "application/pdf", "pdf")));
  $("textDisc").addEventListener("toggle", () => { if ($("textDisc").open) drawFile(); });
  $("btnCopy").addEventListener("click", async () => {
    let msg = "Copied.";
    try { await navigator.clipboard.writeText($("viewIcs").textContent); } catch (e) { msg = "Copying was blocked. Select the text and copy it."; }
    $("copyMsg").textContent = msg;
    $("copyMsg").hidden = false;
    setTimeout(() => { $("copyMsg").hidden = true; }, 6000);
  });
}

// ── the clock ────────────────────────────────────────────────────────────────
// At each new minute the line moves. At midnight the moving dates and "today" move on, and
// at Fajr the day does.
let day = today(), home = "", minute = 0;
function tick() {
  clearTimeout(minute);
  minute = setTimeout(tick, 60000 - (Date.now() % 60000) + 20);
  if (day !== today()) {
    day = today();
    moveRange(S);
    version++;
    render();
  } else if (ui.view === "times" && !blocked().day) {
    const h = homeDay(), slides = $("lit")._sig;
    if (h !== home) { home = h; ui.pick = ui.day ? ui.pick : null; }
    drawTimes(slides !== undefined);
  }
}

$("adjust").innerHTML = C.ADJUST.map(([k, l]) => `<div class="fld" data-step="adjust-${k}" data-label="${l}"></div>`).join("");
$$("[data-step]").forEach(buildStep);
wire();
if (fresh() && placed()) { ui.q = QUESTIONS.find((q) => waiting(q)) || "dates"; ui.reached = QUESTIONS.indexOf(ui.q); history.replaceState(null, "", "#setup"); }
route();
tick();
let width = innerWidth, resized = 0;
addEventListener("resize", () => { clearTimeout(resized); resized = setTimeout(() => { if (innerWidth === width) return; width = innerWidth; render(); }, 60); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(render);
