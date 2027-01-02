/* The day drawn to scale as SVG text: the band of sky, the light cast from one window, and
   the ruler at the foot of the light. No DOM here; colours come from classes in
   css/style.css. */
import * as C from "./core.js";
import { time, typographic } from "./words.js";

const r1 = (v) => Math.round(v * 10) / 10;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const rect = (cls, x, y, w, h) => `<rect class="${cls}" x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"/>`;
const hatch = (id, size, line, base) => `<pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">${base ? `<rect class="hatch-0" width="${size}" height="${size}"/>` : ""}<rect class="hatch-1" width="${line}" height="${size}"/></pattern>`;

const isAsr = (k) => k.startsWith("asr");

// The gutters and heights at a width; the same steps as the page's own breakpoints.
export function measures(W) {
  const wide = W >= 960;
  return { W, wide, gut: wide ? Math.max(40, (W - 1200) / 2) : W < 360 ? 12 : 16, tall: wide ? 64 : 42, thin: wide ? 12 : 8, low: wide ? 28 : 19, names: wide ? 32 : 24, row: wide ? 24 : 18, drop: wide ? 90 : 46, font: wide ? 17 : W < 360 ? 11.5 : 13 };
}

// The prayers as blocks: the two kinds of Asr share one, split by an upright line.
function blocks(v) {
  const out = [];
  for (const w of v.windows.filter((x) => x.kind === "prayer")) {
    const asr = isAsr(w.key) && out.find((b) => isAsr(b.keys[0]));
    if (asr) { asr.keys.push(w.key); asr.split = w.start; asr.end = Math.max(asr.end, w.end); }
    else out.push({ keys: [w.key], start: w.start, end: w.end, up: w.up, title: w.title });
  }
  // where one runs into the next, the earlier keeps the lower half and the later takes the upper
  for (let i = 1; i < out.length; i++) if (out[i].start < out[i - 1].end) { out[i - 1].lowFrom = out[i].start; out[i].highTo = Math.min(out[i - 1].end, out[i].end); }
  return out;
}

// Names over the blocks, kept apart. When they can't all fit, every second one moves up a row.
function names(list, x, m, measure) {
  const left = m.gut, right = m.W - m.gut;
  const ls = list.map((l) => ({ ...l, w: measure(l.text, m.font, l.on) + 8, c: (x(l.a) + x(l.b)) / 2, at: (x(l.a) + x(l.b)) / 2, row: 0 }));
  const settle = (row) => {
    for (let k = 0; k < 60; k++) {
      row.forEach((l, i) => {
        const n = row[i + 1];
        if (n) { const over = l.c + l.w / 2 - (n.c - n.w / 2); if (over > 0) { l.c -= over / 2; n.c += over / 2; } }
        l.c = Math.max(l.w / 2 + left - 4, Math.min(l.c, right - l.w / 2 + 4));
      });
    }
    return row.every((l, i) => !row[i + 1] || l.c + l.w / 2 <= row[i + 1].c - row[i + 1].w / 2 + 1);
  };
  // a name pushed clear of its own block reads as its neighbour's
  const astray = (l) => l.c + l.w / 2 < x(l.a) || l.c - l.w / 2 > x(l.b);
  if (!settle(ls) || ls.some(astray)) {
    ls.forEach((l, i) => { l.c = l.at; l.row = i % 2; });
    settle(ls.filter((l) => l.row === 0));
    settle(ls.filter((l) => l.row === 1));
  }
  return ls;
}

/* The band and the wedge under it.
   o: { W, cast: the window the light falls from (or the next one, with ghost), ghost, now,
        from: [left, right] to draw the wedge's top edge at instead (while it slides),
        place, tz, measure(text, size, bold) }
   Returns { svg, height, edges, at(px): the instant under a point }. */
export function band(v, o) {
  const m = measures(o.W), { W, gut } = m, bw = W - 2 * gut;
  const x = (t) => gut + ((Math.min(Math.max(t, v.from), v.to) - v.from) / (v.to - v.from)) * bw;
  const bs = blocks(v), cast = o.cast;
  const change = C.clockChange(v.from, v.to, o.tz);
  const labels = [];
  for (const b of bs) {
    const on = !!cast && !o.ghost && (b.keys.includes(cast.key) || (cast.key === "sunset" && isAsr(b.keys[0])));
    if (b.split) {
      const named = b.title !== C.EVENT.asr1.title;
      labels.push({ text: named ? typographic(b.title) : "Asr", a: b.start, b: b.split, on: on && cast.key !== "asr2" }, { text: "Mithlain", a: b.split, b: b.end, on: on && cast.key === "asr2" });
    } else labels.push({ text: typographic(b.title), a: b.start, b: b.end, on });
  }
  if (change) labels.push({ text: change.minutes > 0 ? "Clocks forward" : "Clocks back", a: change.at, b: change.at, on: false, tick: true });
  labels.sort((p, q) => p.a - q.a);
  const ls = names(labels, x, m, o.measure);
  const top = m.names + (ls.some((l) => l.row) ? m.row : 0), base = top + m.tall, H = base + m.drop;
  const sky = (r, y, h) => rect(`sky-${r.sky}`, x(r.start), y, x(r.end) - x(r.start) + 0.4, h);
  const id = o.id || "hatch";
  let s = `<defs>${hatch(id, 5, 2, true)}</defs>`;

  // the closed sky: a thin strip
  const up = (t) => t >= v.t.sunrise && t < v.t.sunset;
  for (const r of C.skyRuns(v.from, v.to, o.place, up)) s += sky(r, base - m.thin, m.thin);

  // the light, or two dashed lines from the window to come
  let edges = null;
  if (cast) {
    edges = cast.start >= v.to ? [gut + bw - 1, gut + bw] : [x(cast.start), x(cast.end)];
    const [a, b] = o.from || edges;
    if (o.ghost) s += `<path class="to-come" d="M${r1(a)} ${base}L0 ${H}M${r1(b)} ${base}L${W} ${H}"/>`;
    else {
      const f = (t) => (t - cast.start) / (cast.end - cast.start);
      for (const r of C.skyRuns(cast.start, cast.end, o.place, cast.up)) {
        const p = f(r.start), q = f(r.end);
        s += `<path class="sky-${r.sky}" d="M${r1(a + (b - a) * p)} ${base - 0.5}H${r1(a + (b - a) * q)}L${r1(W * q + 0.4)} ${H + 1}H${r1(W * p)}Z"/>`;
      }
    }
  }

  // the windows, each with an outline and a gap of plain ground at its sides
  const mid = top + m.tall / 2;
  for (const b of bs) {
    const low = b.lowFrom ?? b.end, high = b.highTo ?? b.start;
    for (const r of C.skyRuns(b.start, b.end, o.place, b.up)) {
      for (const [from, to, y, h] of [[b.start, high, top, m.tall / 2], [high, low, top, m.tall], [low, b.end, mid, m.tall / 2]]) {
        const a = Math.max(r.start, from), c = Math.min(r.end, to);
        if (c > a) s += sky({ sky: r.sky, start: a, end: c }, y, h);
      }
    }
    s += `<path class="gap" d="M${r1(x(b.start))} ${top - 1}V${b.highTo ? mid : base}M${r1(x(b.end))} ${b.lowFrom ? mid : top - 1}V${base}"/>`;
  }
  for (const b of bs) {
    const a = r1(x(b.start) + 1), z = r1(Math.max(x(b.start) + 2, x(b.end) - 1));
    const h = b.highTo && r1(x(b.highTo)), l = b.lowFrom && r1(x(b.lowFrom) - 1);
    s += `<path class="edge" d="M${a} ${top}${l ? `H${l}V${mid}H${z}` : `H${z}`}V${base}${h ? `H${h}V${mid}H${a}` : `H${a}`}Z"/>`;
    if (b.split) s += `<path class="edge" d="M${r1(x(b.split))} ${b.highTo > b.split ? `${top}V${mid}` : `${top}V${base}`}"/>`;
  }
  // low blocks on the baseline: hatched for makrooh, plain for the optional windows
  for (const w of v.windows.filter((q) => q.kind !== "prayer")) {
    const a = x(w.start), b = x(w.end);
    if (w.kind === "makrooh") { const ww = Math.max(3, b - a); s += `<rect class="mk" fill="url(#${id})" x="${r1(b - ww)}" y="${base - m.low}" width="${r1(ww)}" height="${m.low}"/>`; }
    else { for (const r of C.skyRuns(w.start, w.end, o.place, w.up)) s += sky(r, base - m.low, m.low); s += `<rect class="edge" x="${r1(a + 1)}" y="${base - m.low}" width="${r1(Math.max(1, b - a - 2))}" height="${m.low}"/>`; }
  }
  // the lines first, so a name they'd cross keeps its plain ground
  const yOf = (l) => top - (m.wide ? 11 : 8) - l.row * m.row;
  for (const l of ls) {
    const y = yOf(l), c = r1(l.c);
    if (l.tick) s += `<path class="tick" d="M${r1(l.at)} ${y + 4}V${base}"/>`;
    else if (l.row) s += `<path class="lead" d="M${c} ${y + 4}V${top}"/>`;
  }
  for (const l of ls) s += `<text class="${l.on ? "on" : ""}" x="${r1(l.c)}" y="${yOf(l)}">${esc(l.text)}</text>`;
  if (o.now != null && o.now >= v.from && o.now < v.to) {
    const n = r1(x(o.now));
    s += `<path class="now-gap" d="M${n} ${top - 3}V${base + 1}"/><path class="now" d="M${n} ${top - 4}V${base + 1}"/>`;
  }
  return { svg: s, height: H, edges, at: (px) => v.from + ((px - gut) / bw) * (v.to - v.from) };
}

// The panel's stripes, as wide as the light: a CSS gradient with hard edges.
export function stripes(w, place) {
  const f = (t) => (((t - w.start) / (w.end - w.start)) * 100).toFixed(2) + "%";
  return `linear-gradient(90deg, ${C.skyRuns(w.start, w.end, place, w.up).map((r) => `var(--sky-${r.sky}) ${f(r.start)} ${f(r.end)}`).join(", ")})`;
}

// The ruler: time gone is a line, time left a bar, and its makrooh part is hatched.
// now: null for a window that isn't the one that's open. Returns { svg, height, label }.
export function ruler(w, v, { W, now, s, id = "ruler-hatch" }) {
  const m = measures(W), y = m.wide ? 56 : 42, th = m.wide ? 20 : 16, H = m.wide ? 108 : 80;
  const X = (t) => ((t - w.start) / (w.end - w.start)) * W;
  const mk = w.kind === "makrooh" ? w : v.windows.find((q) => q.kind === "makrooh" && q.start >= w.start && q.end <= w.end && q.end > (now ?? w.start));
  const from = now ?? w.start, hatchAt = mk ? Math.max(mk.start, from) : w.end;
  let g = `<defs>${hatch(id, 9, 4, false)}</defs>`;
  if (now != null) g += `<path class="gone" d="M0 ${y - 2}H${r1(X(now))}"/>`;
  if (now == null) g += `<path class="gone" d="M0 ${y - 2}H${r1(X(hatchAt))}"/>`;
  else if (hatchAt > from) g += rect("left-bar", X(from), y - th, X(hatchAt) - X(from), th);
  if (mk) g += `<rect class="left-mk" fill="url(#${id})" x="${r1(X(hatchAt))}" y="${y - th + 1}" width="${r1(Math.max(0, X(mk.end) - X(hatchAt) - 1))}" height="${th - 2}"/>`;
  if (mk && now != null && mk.end < w.end) g += rect("left-bar", X(mk.end), y - th, W - X(mk.end), th);
  const label = !!mk && mk !== w && !(now != null && now >= mk.start);
  if (label) g += `<text x="${r1(W - m.gut)}" y="${y + (m.wide ? 28 : 20)}" text-anchor="end">Makrooh from ${esc(time(mk.start, s))}</text>`;
  if (now != null) {
    const n = Math.max(26, Math.min(X(now), W - 26));
    g += `<path class="at" d="M${r1(X(now))} ${y - th - 5}V${y + 1}"/><text class="now" x="${r1(n)}" y="${y - th - 10}" text-anchor="middle">Now</text>`;
  }
  return { svg: g, height: H, label };
}
