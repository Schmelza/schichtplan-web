import { clampAllowedYear, parseIntParam, isValidFiberTeam, FIBER_TEAM_ERROR, shiftForDate, getFerienSetForYear, isFerien, getFeiertageSetForYear, isHoliday, TEL, statsInc } from "./_common.js";

// PDF v3: Quartalslayout (A4 quer). Vier Spalten = vier Quartale, je Spalte drei Monatskalender
// untereinander. Jeder Tag ist ein Feld:
//   Farbe        = Schicht (Gelb Früh, Rot Spät, Blau Nacht)
//   Schraffur    = Schulferien
//   Rahmen + FT  = Feiertag (freie Feiertage zusätzlich rosa hinterlegt)

const SHIFT_COLORS = { F: "#ffff00", S: "#ff0000", N: "#00b0f0" };
const HOLIDAY_BG = "#ffc8c8";
const HEADER_BG = "#c6e0b4";
const FREE_BG = "#ffffff";
const WEEKEND_BG = "#eef0f3";
const GRID = "#cbd5e1";
const HATCH = "#1e3a5f";
const INK = "#111827";
const SLATE = "#334155";

const MONTHS_DE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const WEEKDAYS = ["MO", "DI", "MI", "DO", "FR", "SA", "SO"];

function shiftLetter(shift) {
  const s = String(shift || "").toLowerCase();
  if (s === "früh") return "F";
  if (s === "spät") return "S";
  if (s === "nacht") return "N";
  return "";
}

// ---- Helvetica-Schriftbreiten (Tausendstel der Schriftgröße) zum Zentrieren von Text
const HW = { " ": 278, ".": 278, ",": 278, ":": 278, "-": 333, "\u00B7": 278, "\u2013": 556, "\u00A9": 737, "/": 278,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500 };
const HB = { " ": 278, ".": 278, ",": 278, ":": 333, "-": 333, "\u00B7": 278, "\u2013": 556, "\u00A9": 737, "/": 278,
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889, n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500 };
const UMLAUT_BASE = { "Ä": "A", "Ö": "O", "Ü": "U", "ä": "a", "ö": "o", "ü": "u", "ß": "b" };
function textWidth(str, size, bold) {
  const t = bold ? HB : HW;
  let w = 0;
  for (const ch of String(str)) w += (t[ch] ?? t[UMLAUT_BASE[ch]] ?? 556);
  return (w / 1000) * size;
}

function pdfEscape(str) {
  // Nur ASCII im PDF-Text: alles andere als Oktal-Escape (WinAnsi), damit die Byte-Offsets stimmen.
  const WIN = { 0x2013: 0x96, 0x2014: 0x97, 0x2022: 0x95 };
  const s = String(str ?? "");
  let out = "";
  for (let i = 0; i < s.length; i++) {
    let code = s.charCodeAt(i);
    if (code === 0x5C) { out += "\\\\"; continue; }
    if (code === 0x28) { out += "\\("; continue; }
    if (code === 0x29) { out += "\\)"; continue; }
    if (code >= 0x20 && code <= 0x7E) { out += s[i]; continue; }
    if (WIN[code]) code = WIN[code];
    if (code <= 0xFF) { out += "\\" + code.toString(8).padStart(3, "0"); continue; }
    out += "?";
  }
  return out;
}

function rgb01(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}
const n = (v) => String(Math.round(v * 100) / 100);

const PAGE = { w: 842, h: 595 };

function buildPdf(draw) {
  const ops = [];
  const g = {
    fillColor: (hex) => { const [r, gg, b] = rgb01(hex); ops.push(`${n(r)} ${n(gg)} ${n(b)} rg`); },
    strokeColor: (hex) => { const [r, gg, b] = rgb01(hex); ops.push(`${n(r)} ${n(gg)} ${n(b)} RG`); },
    lineWidth: (w) => ops.push(`${n(w)} w`),
    rectFill: (x, y, w, h) => ops.push(`${n(x)} ${n(y)} ${n(w)} ${n(h)} re f`),
    rectStroke: (x, y, w, h) => ops.push(`${n(x)} ${n(y)} ${n(w)} ${n(h)} re S`),
    line: (x1, y1, x2, y2) => ops.push(`${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`),
    save: () => ops.push("q"),
    restore: () => ops.push("Q"),
    clip: (x, y, w, h) => ops.push(`${n(x)} ${n(y)} ${n(w)} ${n(h)} re W n`),
    text: (x, y, size, str, bold = false) => ops.push(`BT /${bold ? "F2" : "F1"} ${n(size)} Tf ${n(x)} ${n(y)} Td (${pdfEscape(str)}) Tj ET`),
    comment: (s) => ops.push("% " + String(s).replace(/[^\x20-\x7E]/g, "?")),
  };
  draw(g);
  const content = ops.join("\n") + "\n";

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  const addObj = (num, body) => { offsets[num] = pdf.length; pdf += `${num} 0 obj\n${body}\nendobj\n`; };
  addObj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  addObj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  addObj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`);
  addObj(4, `<< /Length ${content.length} >>\nstream\n${content}endstream`);
  addObj(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  addObj(6, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const xrefPos = pdf.length;
  pdf += "xref\n0 7\n0000000000 65535 f \n";
  for (let i = 1; i <= 6; i++) pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

// Schraffur (45 Grad) innerhalb eines Feldes
function hatch(g, x, y, w, h) {
  g.save();
  g.clip(x, y, w, h);
  g.strokeColor(HATCH);
  g.lineWidth(0.45);
  const step = 3.4;
  for (let off = -h; off < w; off += step) g.line(x + off, y, x + off + h, y + h);
  g.restore();
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const fiber = parseIntParam(url, "fiber");
  const team = parseIntParam(url, "team");
  const year = parseIntParam(url, "year");
  const dl = url.searchParams.get("dl");
  const nostat = url.searchParams.get("nostat") === "1"; // Anzeige in der Zwischenseite zählt nicht mit

  if (!fiber || !team || !year) return new Response("Missing params: fiber, team, year", { status: 400 });
  if (!isValidFiberTeam(fiber, team)) return new Response(FIBER_TEAM_ERROR, { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });

  const yr = clampAllowedYear(year);
  if (!yr.ok) return new Response(`year muss ${yr.minYear} bis ${yr.maxYear} sein`, { status: 400 });

  const ferienSet = await getFerienSetForYear(year);
  const feiertagSet = await getFeiertageSetForYear(year);

  const tel = (fiber === 1 ? TEL.fiber1 : TEL.fiber2);
  const telLines = [tel.b, tel.m, tel.t];

  const pdfBytes = buildPdf((g) => {
    const M = 24;                                   // Seitenrand
    const W = PAGE.w, H = PAGE.h;

    // ---- Kopf: Titel links, Kontakt rechts
    g.fillColor(INK);
    g.text(M, H - M - 20, 22, `SCHICHTPLAN ${year}`, true);
    g.fillColor("#475569");
    g.text(M, H - M - 36, 11, `Fiber ${fiber} \u00B7 P${team}`, true);
    g.fillColor("#94a3b8");
    g.text(M, H - M - 49, 7.5, "Printed by: Johannes Trippen\u00A9");

    const boxW = 190, boxH = 44, boxX = W - M - boxW, boxY = H - M - boxH;
    g.strokeColor(INK); g.lineWidth(0.8); g.rectStroke(boxX, boxY, boxW, boxH);
    g.fillColor(INK);
    telLines.forEach((line, i) => {
      g.text(boxX + boxW / 2 - textWidth(line, 9, false) / 2, boxY + boxH - 14 - i * 12, 9, line);
    });
    g.strokeColor("#cbd5e1"); g.lineWidth(0.8); g.line(M, H - M - 56, W - M, H - M - 56);

    // ---- Raster: 4 Spalten (Quartale), je 3 Monate untereinander
    const gap = 10;
    const colW = (W - 2 * M - 3 * gap) / 4;
    const contentTop = H - M - 62;
    const legendH = 26;
    const contentBottom = M + legendH;
    const qBarH = 14, qBarGap = 4;
    const monthGap = 6;
    const monthH = (contentTop - contentBottom - qBarH - qBarGap - 2 * monthGap) / 3;
    const titleH = 14, wdH = 10;
    const rowH = (monthH - titleH - wdH) / 6;
    const cw = colW / 7;

    for (let q = 0; q < 4; q++) {
      const colX = M + q * (colW + gap);

      // Quartalsbalken
      g.fillColor(SLATE); g.rectFill(colX, contentTop - qBarH, colW, qBarH);
      const qLabel = `${q + 1}. QUARTAL`;
      g.fillColor("#ffffff");
      g.text(colX + colW / 2 - textWidth(qLabel, 8.5, true) / 2, contentTop - qBarH + 4.2, 8.5, qLabel, true);

      for (let k = 0; k < 3; k++) {
        const m = q * 3 + k;
        const top = contentTop - qBarH - qBarGap - k * (monthH + monthGap);
        const bottom = top - monthH;

        // Monatstitel
        g.fillColor(HEADER_BG); g.rectFill(colX, top - titleH, colW, titleH);
        const mName = MONTHS_DE[m].toUpperCase();
        g.fillColor(INK);
        g.text(colX + colW / 2 - textWidth(mName, 9.5, true) / 2, top - titleH + 4, 9.5, mName, true);

        // Wochentage
        g.fillColor("#f1f5f9"); g.rectFill(colX, top - titleH - wdH, colW, wdH);
        WEEKDAYS.forEach((wd, i) => {
          g.fillColor(i >= 5 ? "#b91c1c" : "#475569");
          g.text(colX + i * cw + cw / 2 - textWidth(wd, 6.5, true) / 2, top - titleH - wdH + 2.8, 6.5, wd, true);
        });

        // Tage
        const gridTop = top - titleH - wdH;
        const first = new Date(Date.UTC(year, m, 1));
        const offset = (first.getUTCDay() + 6) % 7;                 // Montag = 0
        const dim = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();

        // leere Felder (Rest der Wochen) zart hinterlegen
        g.strokeColor(GRID); g.lineWidth(0.4);
        for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) {
          g.rectStroke(colX + c * cw, gridTop - (r + 1) * rowH, cw, rowH);
        }

        for (let day = 1; day <= dim; day++) {
          const d = new Date(Date.UTC(year, m, day));
          const idx = offset + day - 1;
          const col = idx % 7, row = Math.floor(idx / 7);
          const x = colX + col * cw, y = gridTop - (row + 1) * rowH;

          const letter = shiftLetter(shiftForDate(fiber, team, d));
          const hol = isHoliday(feiertagSet, d);
          const vac = isFerien(ferienSet, d);
          const weekend = col >= 5;

          g.comment(`D ${year}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")} ${letter || "-"} ${hol ? "H" : "-"} ${vac ? "V" : "-"} c${col} r${row} q${q}`);

          const bg = letter ? SHIFT_COLORS[letter] : hol ? HOLIDAY_BG : weekend ? WEEKEND_BG : FREE_BG;
          g.fillColor(bg); g.rectFill(x, y, cw, rowH);
          if (vac) hatch(g, x, y, cw, rowH);
          g.strokeColor(GRID); g.lineWidth(0.4); g.rectStroke(x, y, cw, rowH);

          const fg = letter === "S" ? "#ffffff" : INK;
          const ds = String(day);
          g.fillColor(fg);
          g.text(x + cw / 2 - textWidth(ds, 9, true) / 2, y + rowH / 2 - 3.2, 9, ds, true);

          if (hol) {
            g.strokeColor("#000000"); g.lineWidth(1.3);
            g.rectStroke(x + 0.7, y + 0.7, cw - 1.4, rowH - 1.4);
            g.fillColor(fg);
            g.text(x + 2.2, y + rowH - 6.2, 4.8, "FT", true);
          }
        }

        // Rahmen um den Monat
        g.strokeColor("#94a3b8"); g.lineWidth(0.7); g.rectStroke(colX, bottom, colW, monthH);
      }
    }

    // ---- Legende
    const items = [
      { label: "F = Früh", bg: SHIFT_COLORS.F },
      { label: "S = Spät", bg: SHIFT_COLORS.S },
      { label: "N = Nacht", bg: SHIFT_COLORS.N },
      { label: "Frei", bg: FREE_BG },
      { label: "Feiertag (FT)", bg: HOLIDAY_BG, ft: true },
      { label: "Ferien (schraffiert)", bg: FREE_BG, vac: true },
    ];
    const bw = 18, bh = 11, pad = 5, sp = 16, fs = 8.5;
    const total = items.reduce((s, it) => s + bw + pad + textWidth(it.label, fs, false), 0) + sp * (items.length - 1);
    let lx = W / 2 - total / 2;
    const ly = M + 4;
    for (const it of items) {
      g.fillColor(it.bg); g.rectFill(lx, ly, bw, bh);
      if (it.vac) hatch(g, lx, ly, bw, bh);
      g.strokeColor(GRID); g.lineWidth(0.5); g.rectStroke(lx, ly, bw, bh);
      if (it.ft) {
        g.strokeColor("#000000"); g.lineWidth(1.3); g.rectStroke(lx + 0.7, ly + 0.7, bw - 1.4, bh - 1.4);
        g.fillColor(INK); g.text(lx + 2.2, ly + bh - 6, 4.8, "FT", true);
      }
      g.fillColor(INK);
      g.text(lx + bw + pad, ly + 2.6, fs, it.label);
      lx += bw + pad + textWidth(it.label, fs, false) + sp;
    }
  });

  // Statistik (D1): PDF v3 geöffnet/heruntergeladen (nicht bei nostat=1)
  try {
    if (!nostat) await statsInc(env?.STATS_DB, { fiber, team, year, kind: "pdfv3" });
  } catch (_) { /* Statistik darf das PDF nie verhindern */ }

  const filename = `Schichtplan-Fiber${fiber}-P${team}-${year}-v3.pdf`;
  const isDownload = (dl === "1");
  return new Response(pdfBytes, {
    headers: {
      "content-type": isDownload ? "application/octet-stream" : "application/pdf",
      "content-disposition": `${isDownload ? "attachment" : "inline"}; filename="${filename}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}
