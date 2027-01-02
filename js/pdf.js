/* The printed month: a small PDF writer (no dependencies, no DOM, so the unit tests run it
   in Node), the page layout, and the same pages as SVG for the preview. Text is set in the
   PDF's built-in Helvetica, which every reader has, so nothing is embedded; widths below are
   Helvetica's own metrics, which right-aligned times and fitted columns need. Black and
   grey on white, for printing. */
import * as C from "./core.js";
import * as T from "./words.js";

// Helvetica and Helvetica-Bold advance widths (1/1000 em) for " " (32) to "~" (126).
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
// The few characters past ASCII that the layout itself uses, as WinAnsi codes and widths.
const SPECIAL = { "–": [0x96, 556], "−": [0x96, 556], "—": [0x97, 1000], "·": [0xb7, 278], "°": [0xb0, 400], "‘": [0x91, 222], "’": [0x92, 222], "“": [0x93, 333], "”": [0x94, 333], "•": [0x95, 350], "…": [0x85, 1000] };

// One character as [WinAnsi byte, width in regular, width in bold]. Accented Latin letters
// keep their own byte and take their base letter's width; anything WinAnsi can't hold
// becomes its base letter, or "?".
function glyph(ch) {
  const code = ch.codePointAt(0);
  if (ch === " " || ch === " " || ch === " ") return [32, 278, 278]; // the thin spaces Intl puts before AM/PM
  if (code >= 32 && code <= 126) return [code, W_REG[code - 32], W_BOLD[code - 32]];
  if (SPECIAL[ch]) return [SPECIAL[ch][0], SPECIAL[ch][1], SPECIAL[ch][1]];
  const base = ch.normalize("NFD")[0];
  const b = base.codePointAt(0);
  const wr = b >= 32 && b <= 126 ? W_REG[b - 32] : 556, wb = b >= 32 && b <= 126 ? W_BOLD[b - 32] : 611;
  if (code >= 0xa0 && code <= 0xff) return [code, wr, wb];
  if (b >= 32 && b <= 126) return [b, wr, wb];
  return [63, 556, 611];
}
export function textWidth(str, size, bold = false) {
  let w = 0;
  for (const ch of String(str)) w += glyph(ch)[bold ? 2 : 1];
  return (w * size) / 1000;
}
// A PDF string literal in WinAnsi.
function pdfString(str) {
  let out = "(";
  for (const ch of String(str)) {
    const c = glyph(ch)[0];
    out += c === 40 || c === 41 || c === 92 ? "\\" + String.fromCharCode(c) : String.fromCharCode(c);
  }
  return out + ")";
}
const n = (v) => (Math.round(v * 100) / 100).toString();

// A page's drawing operations, kept as data: the PDF and the preview draw the same list.
// y runs down from the top here; writePdf turns it over.
class Page {
  constructor() { this.ops = []; }
  text(x, y, str, size, { bold = false, grey = 0, align = "left" } = {}) { this.ops.push({ op: "text", x, y, str: String(str), size, bold, grey, align }); }
  line(x1, y1, x2, y2, width, grey = 0, dash = 0) { this.ops.push({ op: "line", x1, y1, x2, y2, width, grey, dash }); }
  rect(x, y, w, h, grey) { this.ops.push({ op: "rect", x, y, w, h, grey }); }
}
function pdfOp(o, H) {
  if (o.op === "text") return `BT /${o.bold ? "F2" : "F1"} ${n(o.size)} Tf ${n(o.grey)} g ${n(o.align === "right" ? o.x - textWidth(o.str, o.size, o.bold) : o.x)} ${n(H - o.y)} Td ${pdfString(o.str)} Tj ET`;
  if (o.op === "rect") return `${n(o.grey)} g ${n(o.x)} ${n(H - o.y - o.h)} ${n(o.w)} ${n(o.h)} re f`;
  const line = `${n(o.width)} w ${n(o.grey)} G ${n(o.x1)} ${n(H - o.y1)} m ${n(o.x2)} ${n(H - o.y2)} l S`;
  return o.dash ? `[${n(o.dash)}] 0 d ${line} [] 0 d` : line;
}
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ink = (grey) => { const h = Math.round(grey * 255).toString(16).padStart(2, "0"); return `#${h}${h}${h}`; };
function svgOp(o) {
  if (o.op === "text") return `<text x="${n(o.x)}" y="${n(o.y)}" font-size="${n(o.size)}"${o.bold ? ' font-weight="700"' : ""}${o.align === "right" ? ' text-anchor="end"' : ""} fill="${ink(o.grey)}">${esc(o.str)}</text>`;
  if (o.op === "rect") return `<rect x="${n(o.x)}" y="${n(o.y)}" width="${n(o.w)}" height="${n(o.h)}" fill="${ink(o.grey)}"/>`;
  return `<path d="M${n(o.x1)} ${n(o.y1)}L${n(o.x2)} ${n(o.y2)}" stroke="${ink(o.grey)}" stroke-width="${n(o.width)}"${o.dash ? ` stroke-dasharray="${n(o.dash)}"` : ""}/>`;
}

// Assembles pages into a PDF file (bytes).
export function writePdf(pages, { width, height, title = "" }) {
  const objs = [];
  const add = (body) => objs.push(body) && objs.length;
  const catalog = add(null), tree = add(null);
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const info = add(`<< /Title ${pdfString(title)} /Creator (Prayer Calendar) >>`);
  const kids = [];
  for (const p of pages) {
    const stream = p.ops.map((o) => pdfOp(o, height)).join("\n");
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${n(width)} ${n(height)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objs[tree - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;
  // Every character is one byte (WinAnsi), so string offsets are byte offsets.
  let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets = [];
  objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i);
  return bytes;
}

export const PAPER = { letter: { label: "Letter", width: 612, height: 792 }, a4: { label: "A4", width: 595.28, height: 841.89 } };

// The layout, in points.
const M = 36; // the margins
const TOP = 174; // the first row's top: the title, the band and the headings are above it
const ROWS = 31; // every page has room for a full month, so pages match on a wall
const BAND = 82, BAND_H = 20; // the band's top and height
const NOTE = 8.5, NOTE_GAP = 11; // the lines at the foot

// Text cut to fit, with an ellipsis, once it's as small as it may get.
function fitted(str, room, size, min, bold) {
  while (size > min && textWidth(str, size, bold) > room) size -= 0.25;
  if (textWidth(str, size, bold) > room) { do str = str.slice(0, -1); while (str && textWidth(str + "…", size, bold) > room); str = str.trimEnd() + "…"; }
  return { str, size };
}
// Words set in lines no wider than room. A word wider than that keeps a line to itself.
function wrap(str, room, size, bold) {
  const lines = [];
  for (const word of str.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && textWidth(`${last} ${word}`, size, bold) <= room) lines[lines.length - 1] += " " + word;
    else lines.push(word);
  }
  return lines;
}

// An extra column that shows the same as the prayer beside it on every day is named in that
// prayer's heading instead: "Dhuhr, zawal".
function merged(cols, days, s) {
  const same = (a, b) => days.every((t) => { const x = C.columnTime(t, a, s), y = C.columnTime(t, b, s); return t.polar || x === y; });
  const out = cols.map((c) => ({ ...c })), gone = new Set();
  for (const c of out) {
    if (!c.extra) continue;
    const near = out.find((m) => !m.extra && same(c, m));
    if (!near) continue;
    gone.add(c);
    near.label += `, ${/^[A-Z][a-z]/.test(c.label) ? c.label[0].toLowerCase() + c.label.slice(1) : c.label}`;
  }
  return out.filter((c) => !gone.has(c));
}

// The pages for the settings' place and dates.
// opts: { paper: "letter" | "a4", monthPages: start each month on a new page,
//         extras: { [EXTRA_COLUMNS key]: true }, hijri: a Hijri date column }
function layout(s, w, opts) {
  const { width: PW, height: PH } = PAPER[opts.paper] || PAPER.letter;
  const days = w.days, right = PW - M, avail = right - M;
  const cols = merged(C.tableColumns(s, opts.extras || {}, days), days, s);
  const nx = cols.filter((c) => c.extra).length, many = nx > 0;
  const hijri = !!opts.hijri && days.length > 0 && !!C.hijri(days[0].date);
  const parts = (v) => C.clockParts(v, s.place.tz, s.clock !== "24");

  // pages of 31 rows; a month that starts part way down takes a row for its name
  const sheets = [];
  let month = "";
  for (const t of days) {
    const mo = t.date.slice(0, 7), fresh = mo !== month;
    let page = sheets[sheets.length - 1];
    if (!page || (fresh && opts.monthPages) || page.rows + (fresh ? 2 : 1) > ROWS) sheets.push((page = { days: [], rows: 0, first: mo }));
    else if (fresh) page.rows++;
    page.days.push(t);
    page.rows++;
    month = mo;
  }

  // the foot: what's the same on every page, then what only some pages need
  const ends = cols.some((c) => c.ends);
  const how = `Each prayer stays open until the next time ${many ? "under a bold heading" : "in its row"}${ends ? ", or until the time in its \u201cends\u201d column" : ""}.` +
    (s.asr === "both" && !s.asrSplit ? ` Asr from either time stays open until ${cols.some((c) => c.key === "asr2End") ? "Asr ends" : C.eventTitle(s, "maghrib")}.` : "");
  const lines = (str) => wrap(str, avail, NOTE, false);
  const fixed = [how, T.typographic(C.source(s)), C.changesSummary(s)].filter(Boolean).flatMap(lines);
  for (const p of sheets) {
    const ruled = p.days.filter((t) => !t.polar && cols.some((c) => C.fromRule(t, c)));
    p.notes = [...fixed, ...(ruled.length ? lines("* " + T.ruleNote(s, ruled.some((t) => t.adjusted.dark))) : [])];
    p.days.forEach((t, i) => {
      const shift = i ? C.clockShift(t.date, s) : 0;
      if (shift) p.notes.push(...lines(`The dashed line is where clocks go ${shift > 0 ? "forward" : "back"} ${Math.abs(shift) === 60 ? "1 hour" : Math.abs(shift) + " minutes"}, on ${T.monthDay(t.date, t.date)}.`));
    });
    if (p.days.some((t) => !t.polar && cols.some((c) => isNaN(C.columnTime(t, c, s))))) p.notes.push(...lines("A dash means there is no such time that day with these settings."));
    p.notes.push("areeb-ece.github.io/PrayerCalendar");
  }
  const foot = Math.max(3, ...sheets.map((p) => p.notes.length));
  const rowH = (PH - M - 7 - (foot - 1) * NOTE_GAP - 7 - TOP) / ROWS;

  // the columns: as wide as their times and headings, with the room left over shared out
  const headText = (c, size, room) => wrap(c.label, room, size, !c.extra);
  const sizes = (fs) => {
    const main = Math.min(fs, rowH - 1.5), x = Math.min(main - 1.5, 10.5), head = Math.min(many ? 8.3 : 11, main * 0.72 + 0.1);
    const date = main - 0.5, hij = Math.min(many ? 9 : 10.5, date - 1.5), dateW = Math.max(0, ...days.map((t) => textWidth(dateLabel(t.date), date, true)));
    const full = (d) => { const h = C.hijri(d); return `${h.day} ${C.HIJRI_MONTHS[h.month - 1]}`; };
    const starts = hijri ? sheets.flatMap((p) => [p.days[0], ...p.days.filter((t) => C.hijri(t.date).day === 1)]) : [];
    const long = !many && Math.max(0, ...starts.map((t) => textWidth(full(t.date), hij))) < 62;
    const hijText = (d, named) => { const h = C.hijri(d); return named ? `${h.day} ${(long ? C.HIJRI_MONTHS : C.HIJRI_SHORT)[h.month - 1]}` : String(h.day); };
    const hijW = hijri ? Math.max(textWidth("30", hij), ...starts.map((t) => textWidth(hijText(t.date, true), hij))) + 6 : 0;
    const each = cols.map((c) => {
      const size = c.extra ? x : main, hs = c.extra ? head - 0.9 : head;
      let time = 0, tail = 0;
      for (const p of sheets) {
        const h = p.halves.main[cols.indexOf(c)];
        for (const t of p.days) {
          const v = t.polar ? NaN : C.columnTime(t, c, s);
          if (isNaN(v)) continue;
          const q = parts(v);
          time = Math.max(time, textWidth(q.time, size, true));
          tail = Math.max(tail, (q.half && q.half !== h ? textWidth(q.half, size * 0.5) + 1.5 : 0) + (C.fromRule(t, c) ? textWidth("*", size) + 0.5 : 0));
        }
      }
      return { c, size, hs, time, tail, w: Math.max(time + tail, ...c.label.split(/\s+/).map((l) => Math.min(66, textWidth(l, hs, !c.extra)) + tail)) };
    });
    return { main, date, hij, dateW, hijText, hijW, each, left: dateW + 12 + hijW, total: each.reduce((a, e) => a + e.w, 0) };
  };
  for (const p of sheets) p.halves = T.halves(cols, p.days, s);
  let fs = many ? Math.max(11.5, 15 - 0.9 * nx) : 15.5, z = sizes(fs);
  let least = 8; // a closer gap first, then smaller type
  while (fs > 5 && z.left + z.total + least * cols.length > avail) { if (least > 5) least -= 0.5; else z = sizes((fs -= 0.25)); }
  const gap = (avail - z.left - z.total) / cols.length;
  let at = M + z.left;
  for (const e of z.each) { at += gap + e.w; e.x = at - e.tail; e.room = e.w - e.tail + gap - 4; }

  const pages = sheets.map((p) => {
    const page = new Page(), name = T.monthName(p.first + "-01");
    page.text(M, M + 26, name, 34, { bold: true });
    const place = fitted(s.place.name || "Prayer times", avail - textWidth(name, 34, true) - 20, 15, 9, true);
    page.text(right, M + 26, place.str, place.size, { bold: true, align: "right" });
    if (hijri) {
      // the Hijri months the page falls in; the year isn't anywhere else
      const a = C.hijri(p.days[0].date), b = C.hijri(p.days[p.days.length - 1].date), m = (h) => C.HIJRI_MONTHS[h.month - 1];
      page.text(right, M + 39, a.month === b.month && a.year === b.year ? `${m(a)} ${a.year}` : `${m(a)}${a.year !== b.year ? " " + a.year : ""} \u2013 ${m(b)} ${b.year}`, 10.5, { align: "right", grey: 0.2 });
    }

    // the first day's band, with each opening led down to its column
    const d = p.days.find((t) => !t.polar), v = d && C.dayView(d.date, s);
    const base = BAND + BAND_H;
    if (v) {
      const bx = (t) => M + ((Math.min(Math.max(t, v.from), v.to) - v.from) / (v.to - v.from)) * avail;
      page.line(M, base, right, base, 2.5);
      for (const q of v.windows.filter((x) => x.kind === "prayer")) {
        const a = bx(q.start), b = bx(q.end);
        for (const [x1, y1, x2, y2] of [[a, BAND, b, BAND], [a, BAND, a, base], [b, BAND, b, base]]) page.line(x1, y1, x2, y2, 1.2);
      }
      for (const e of z.each) { const t = d[e.c.key]; if (!isNaN(t)) page.line(bx(t), base + 1, e.x - e.time / 2, TOP - 40, e.c.extra ? 0.45 : 0.8); }
    }
    z.each.forEach((e, i) => {
      let size = e.hs, ls = headText(e.c, size, e.room);
      while (size > 5.5 && (ls.length > 2 || ls.some((l) => textWidth(l, size, !e.c.extra) > e.room))) ls = headText(e.c, (size -= 0.25), e.room);
      ls.slice(0, 2).forEach((l, k, a) => {
        const f = fitted(k === 1 && ls.length > 2 ? ls.slice(1).join(" ") : l, Math.max(e.room, 12), size, 5.5, !e.c.extra);
        page.text(e.x, TOP - 15 - (a.length - 1 - k) * (size + 0.8), f.str, f.size, { bold: !e.c.extra, align: "right" });
      });
      if (p.halves.main[i] && p.halves.show[i]) page.text(e.x, TOP - 5.5, p.halves.main[i], 8, { bold: true, align: "right" });
    });
    page.line(M, TOP, right, TOP, 1.6);

    let y = TOP, mo = p.first, top = true;
    p.days.forEach((t, k) => {
      const now = t.date.slice(0, 7);
      if (now !== mo) {
        page.line(M, y, right, y, 1.3);
        page.text(M, y + rowH * 0.8, T.monthName(t.date), Math.min(15, z.date + 1), { bold: true });
        y += rowH;
        page.line(M, y, right, y, 1.3);
        mo = now;
        top = true;
      }
      if (k && C.clockShift(t.date, s)) page.line(M, y, right, y, 1.4, 0, 4);
      else if (!top) page.line(M, y, right, y, 0.4, 0.6);
      const ty = y + rowH * 0.81, fri = C.weekday(t.date) === 5;
      if (fri) page.rect(M - 4, y + 1.6, z.dateW + 8, rowH - 3, 0);
      page.text(M, ty, dateLabel(t.date), z.date, { bold: fri, grey: fri ? 1 : 0 });
      if (hijri) page.text(M + z.dateW + 12, ty, z.hijText(t.date, k === 0 || C.hijri(t.date).day === 1), z.hij, { grey: 0.2 });
      if (t.polar) page.text(z.each[0].x - z.each[0].time, ty, "No sunrise or sunset", Math.min(z.main, 12));
      else z.each.forEach((e, i) => {
        const at = C.columnTime(t, e.c, s);
        if (isNaN(at)) return page.text(e.x, ty, "\u2013", e.size, { align: "right" });
        const q = parts(at);
        page.text(e.x, ty, q.time, e.size, { bold: fri && !e.c.extra && e.c.key !== "sunrise", align: "right", grey: e.c.extra ? 0.13 : 0 });
        // what follows a time sits past the column's edge, so the digits stay in line
        let x = e.x;
        if (q.half && q.half !== p.halves.main[i]) { page.text(x + 1.5, ty, q.half, e.size * 0.5); x += 1.5 + textWidth(q.half, e.size * 0.5); }
        if (C.fromRule(t, e.c)) page.text(x + 0.5, ty, "*", e.size);
      });
      y += rowH;
      top = false;
    });
    page.line(M, y, right, y, 1.3);
    p.notes.forEach((l, i) => page.text(M, PH - M - 7 - (foot - 1 - i) * NOTE_GAP + 7, l, NOTE));
    return Object.assign(page, { name });
  });
  if (!pages.length) { const page = new Page(); page.text(M, M + 26, "No days in this range.", 15); pages.push(Object.assign(page, { name: "" })); }
  return { pages, width: PW, height: PH };
}
const dateLabel = (d) => `${T.weekdayShort(d)} ${T.dayNumber(d)}`;

// The timetable as a PDF (bytes).
export function timetablePdf(s, w = C.windows(s), opts = {}) {
  const { pages, width, height } = layout(s, w, opts);
  return writePdf(pages, { width, height, title: ["Prayer times", s.place.name].filter(Boolean).join(", ") });
}
// The same pages as SVG, one string each, for the preview.
export function timetableSheets(s, w = C.windows(s), opts = {}) {
  const { pages, width, height } = layout(s, w, opts);
  return pages.map((p) => `<svg viewBox="0 0 ${n(width)} ${n(height)}" role="img" aria-label="The printed page${p.name ? ` for ${p.name}` : ""}" font-family="Helvetica, Arial, 'Liberation Sans', 'Nimbus Sans', sans-serif">${p.ops.map(svgOp).join("")}</svg>`);
}
