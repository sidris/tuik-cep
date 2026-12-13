// @ts-nocheck
// Sunucudaki bot/render.js ile aynı SVG şablonları (veri kartı, haftalık özet). Uygulamada SvgXml ile çizilir.
export const ACCENT = "#D50032";
const BLUE = "#2F6FD0";
const PALETTE = [ACCENT, BLUE, "#1F9D74", "#E08A00", "#7A5AE0", "#6E737B", "#C2185B", "#00838F"];
const INK = "#121417";
const MUTED = "#6E737B";
const FAINT = "#A5AAB1";
const LINE = "#E8E9E5";
const SURFACE = "#F4F5F2";


export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function trFmt(v, birim, dec) {
  const d = dec ?? (birim === "TL" ? 4 : Math.abs(v) >= 1000 ? 1 : 2);
  const s = Number(v).toLocaleString("tr-TR", { minimumFractionDigits: birim ? Math.min(d, 2) : 0, maximumFractionDigits: d });
  if (birim === "%") return `%${s}`;
  return birim ? `${s} ${birim}` : s;
}

// Taşmasız yumuşak eğri (monoton kübik)
export function smoothPath(pts) {
  const n = pts.length;
  if (n < 2) return "";
  if (n === 2) return `M${pts[0][0]},${pts[0][1]}L${pts[1][0]},${pts[1][1]}`;
  const dx = [], dy = [], m = [];
  for (let i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0]); dy.push(pts[i + 1][1] - pts[i][1]); m.push(dx[i] === 0 ? 0 : dy[i] / dx[i]); }
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], h = a * a + b * b;
    if (h > 9) { const k = 3 / Math.sqrt(h); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  const f = (x) => x.toFixed(1);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${f(pts[i][0] + h)},${f(pts[i][1] + t[i] * h)} ${f(pts[i + 1][0] - h)},${f(pts[i + 1][1] - t[i + 1] * h)} ${f(pts[i + 1][0])},${f(pts[i + 1][1])}`;
  }
  return d;
}

const T = (x, y, s, { size = 28, weight = 600, color = INK, anchor = "start", spacing = 0 } = {}) =>
  `<text x="${x}" y="${y}" font-family="Manrope" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ""}>${esc(s)}</text>`;

// Manrope'ta ▲▼ yok; üçgeni çizerek veriyoruz
const tri = (x, y, dir, color, size = 18) => dir === 0
  ? `<circle cx="${x + size / 2}" cy="${y - size / 2}" r="${size / 4}" fill="${color}"/>`
  : dir > 0
    ? `<path d="M${x},${y} L${x + size},${y} L${x + size / 2},${y - size * 0.9} Z" fill="${color}"/>`
    : `<path d="M${x},${y - size * 0.9} L${x + size},${y - size * 0.9} L${x + size / 2},${y} Z" fill="${color}"/>`;

function brand(x, y, label = "Veri Merkezi") {
  return `<circle cx="${x + 9}" cy="${y - 9}" r="9" fill="${ACCENT}"/>${T(x + 28, y, label, { size: 26, weight: 800 })}`;
}

// ------------------------------------------------------------ grafik (Telegram)

export function chartSvg(chart, { width = 1200, height = 760 } = {}) {
  const birim = chart.birim;
  const series = chart.series.slice(0, 5);
  const n = chart.labels.length;
  const all = series.flatMap((s) => s.data).filter((v) => typeof v === "number");
  let min = Math.min(...all), max = Math.max(...all);
  if (chart.type === "bar") { min = Math.min(0, min); max = Math.max(0, max); }
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * 0.08;
  const lo = chart.type === "bar" ? min : min - pad, hi = max + pad;
  const multi = series.length > 1;
  const L = 70, R = width - 150, top = multi ? 300 : 250, bottom = height - 120;
  const iw = R - L, ih = bottom - top;
  const x = (i) => L + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v) => top + ih - ((v - lo) / (hi - lo)) * ih;

  const main = series[0].data;
  let li = main.length - 1; while (li > 0 && main[li] == null) li--;
  let fi = 0; while (fi < main.length - 1 && main[fi] == null) fi++;
  const last = main[li], first = main[fi];
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  out += `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ACCENT}" stop-opacity="0.22"/><stop offset="1" stop-color="${ACCENT}" stop-opacity="0"/></linearGradient></defs>`;
  out += `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`;
  out += brand(L, 64);
  out += T(width - 70, 64, chart.donem || "", { size: 24, weight: 600, color: MUTED, anchor: "end" });
  out += T(L, 118, chart.title || "", { size: 30, weight: 700, color: MUTED });
  if (!multi && typeof last === "number") {
    out += T(L, 196, trFmt(last, birim), { size: 68, weight: 800, spacing: -1.5 });
    if (chart.type === "line" && typeof first === "number" && first !== last) {
      const chg = last - first;
      const txt = birim === "%" ? `${trFmt(Math.abs(chg))} puan` : `%${trFmt(Math.abs((chg / first) * 100))}`;
      const cx = L + 30 + trFmt(last, birim).length * 41;
      out += tri(cx, 186, Math.sign(chg), chg > 0 ? ACCENT : BLUE, 20) + T(cx + 30, 190, txt, { size: 28, weight: 700, color: chg > 0 ? ACCENT : BLUE });
    }
    out += T(width - 70, 196, chart.labels[li] || "", { size: 26, weight: 600, color: MUTED, anchor: "end" });
  } else if (multi) {
    let lx = L, ly = 168;
    series.forEach((s, si) => {
      const v = s.data.filter((d) => typeof d === "number").pop();
      const label = `${s.label}${typeof v === "number" ? `  ${trFmt(v, birim)}` : ""}`;
      const w = 40 + label.length * 15;
      if (lx + w > width - 70) { lx = L; ly += 44; }
      out += `<circle cx="${lx + 10}" cy="${ly - 9}" r="10" fill="${PALETTE[si]}"/>` + T(lx + 30, ly, label, { size: 26, weight: 600 });
      lx += w + 26;
    });
  }
  // ızgara
  [0.25, 0.5, 0.75].forEach((f) => {
    const v = lo + (hi - lo) * f, yy = y(v);
    out += `<line x1="${L}" x2="${R}" y1="${yy}" y2="${yy}" stroke="${LINE}" stroke-width="2" stroke-dasharray="4,10"/>`;
    out += T(R + 18, yy + 9, trFmt(v, birim === "%" ? "%" : undefined, Math.abs(v) >= 1000 ? 0 : 2), { size: 22, weight: 500, color: FAINT });
  });
  if (chart.type === "bar") {
    const bw = Math.max(4, (iw / n) * 0.62);
    if (lo < 0) out += `<line x1="${L}" x2="${R}" y1="${y(0)}" y2="${y(0)}" stroke="${MUTED}" stroke-width="2"/>`;
    main.forEach((v, i) => {
      if (typeof v !== "number") return;
      const on = i === li;
      out += `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${Math.min(y(v), y(0)).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, Math.abs(y(v) - y(0))).toFixed(1)}" rx="${Math.min(6, bw / 2)}" fill="${on ? ACCENT : MUTED}" opacity="${on ? 1 : 0.38}"/>`;
    });
  } else {
    series.forEach((s, si) => {
      const pts = [];
      s.data.forEach((v, i) => { if (typeof v === "number") pts.push([x(i), y(v)]); });
      const d = smoothPath(pts);
      if (!multi && pts.length > 1) out += `<path d="${d}L${pts[pts.length - 1][0].toFixed(1)},${bottom}L${pts[0][0].toFixed(1)},${bottom}Z" fill="url(#g)"/>`;
      out += `<path d="${d}" fill="none" stroke="${PALETTE[si]}" stroke-width="${si === 0 ? 5 : 4}" stroke-linejoin="round" stroke-linecap="round"/>`;
    });
    if (typeof last === "number") out += `<circle cx="${x(li)}" cy="${y(last)}" r="15" fill="${ACCENT}" opacity="0.18"/><circle cx="${x(li)}" cy="${y(last)}" r="8" fill="${ACCENT}" stroke="#FFFFFF" stroke-width="4"/>`;
  }
  out += T(L, bottom + 46, chart.labels[0] || "", { size: 24, weight: 500, color: MUTED });
  out += T(R, bottom + 46, chart.labels[n - 1] || "", { size: 24, weight: 500, color: MUTED, anchor: "end" });
  out += T(L, height - 26, `Kaynak: ${chart.kaynak_adi || "TCMB EVDS"}${chart.kaynak ? ` (${chart.kaynak})` : ""}`, { size: 20, weight: 500, color: FAINT });
  return out + "</svg>";
}

// ------------------------------------------------------------ veri kartı (bülten açıklanınca)

function wrap(text, max) {
  const words = String(text || "").split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max) { if (cur) lines.push(cur); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

const SHORT = [["Tüketici Fiyat Endeksi", "TÜFE"], ["Yurt İçi Üretici Fiyat Endeksi", "Yİ-ÜFE"], ["Dönemsel Gayrisafi Yurt İçi Hasıla", "GSYH"]];
export const shortTitle = (t) => SHORT.reduce((a, [p, q]) => a.replace(p, q), String(t || ""));

// Uzun tutarları kısalt: "25 milyar 874 milyon dolar" → "25,9 mlr $"
export function kisaDeger(s) {
  const t = String(s || "").trim();
  const birim = (u) => { u = String(u || "").trim(); return /^dolar/i.test(u) ? " $" : /^(avro|euro)/i.test(u) ? " €" : /^(TL|lira)/i.test(u) ? " TL" : u ? " " + u : ""; };
  let m = t.match(/^([-−]?)(\d+)\s*milyar\s*(\d+)\s*milyon\s*(.*)$/i);
  if (m) return `${m[1]}${(Number(m[2]) + Number(m[3]) / 1000).toFixed(1).replace(".", ",")} mlr${birim(m[4])}`;
  m = t.match(/^([-−]?[\d.,]+)\s*(milyar|milyon|bin)\s*(.*)$/i);
  if (m) return `${m[1]} ${{ milyar: "mlr", milyon: "mn" }[m[2].toLowerCase()] || m[2]}${birim(m[3])}`;
  return t;
}
// Manrope kalın rakam/harf için ortalama genişlik (em)
const genislik = (s, size) => String(s).length * size * 0.58;

// Değeri sütuna sığdır: önce kısalt, sonra küçült, gerekirse iki satıra böl
export function sigdir(deger, maxW, base) {
  let val = String(deger || "");
  if (genislik(val, base) > maxW) val = kisaDeger(val);
  let size = base;
  while (size > 44 && genislik(val, size) > maxW) size -= 2;
  if (genislik(val, size) <= maxW) return { lines: [val], size };
  size = base;
  let lines = wrap(val, Math.max(4, Math.floor(maxW / (size * 0.58))));
  while (size > 34 && (lines.length > 2 || lines.some((l) => genislik(l, size) > maxW))) {
    size -= 2;
    lines = wrap(val, Math.max(4, Math.floor(maxW / (size * 0.58))));
  }
  return { lines: lines.slice(0, 2), size };
}

export function cardSvg(item, { width = 1080, height = 1080 } = {}) {
  const ai = item.ai || {};
  const figs = (ai.rakamlar || []).slice(0, 3);
  const bk = item.beklenti;
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  out += `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`;
  out += `<rect x="0" y="0" width="${width}" height="330" fill="${ACCENT}"/>`;
  out += `<circle cx="${width - 90}" cy="70" r="200" fill="#FFFFFF" opacity="0.06"/><circle cx="${width - 30}" cy="300" r="120" fill="#FFFFFF" opacity="0.05"/>`;
  out += `<circle cx="81" cy="91" r="9" fill="#FFFFFF"/>` + T(100, 100, "Veri Merkezi", { size: 28, weight: 800, color: "#FFFFFF" });
  const title = shortTitle(item.title);
  wrap(title, 26).slice(0, 2).forEach((l, i) => { out += T(72, 190 + i * 66, l, { size: 58, weight: 800, color: "#FFFFFF", spacing: -1 }); });
  out += T(72, 296, [item.period, item.date ? item.date.slice(0, 10).split("-").reverse().join(".") : ""].filter(Boolean).join(" · "), { size: 28, weight: 600, color: "#FFFFFF" });

  let yy = 420;
  if (figs.length) {
    const colW = (width - 144) / figs.length;
    const fit = figs.map((f) => sigdir(f.deger, colW - 36, figs.length > 2 ? 54 : 66));
    const ek = Math.max(0, ...fit.map((x) => (x.lines.length - 1) * Math.round(x.size * 1.05)));
    figs.forEach((f, i) => {
      const cx = 72 + i * colW;
      if (i) out += `<line x1="${cx - 18}" x2="${cx - 18}" y1="${yy - 40}" y2="${yy + 120 + ek}" stroke="${LINE}" stroke-width="2"/>`;
      wrap(f.etiket, 18).slice(0, 2).forEach((l, j) => { out += T(cx, yy + j * 32, l, { size: 26, weight: 600, color: MUTED }); });
      fit[i].lines.forEach((l, j) => { out += T(cx, yy + 100 + j * Math.round(fit[i].size * 1.05), l, { size: fit[i].size, weight: 800, spacing: -1 }); });
      if (f.degisim) out += T(cx, yy + 142 + ek, f.degisim, { size: 24, weight: 600, color: MUTED });
    });
    yy += 220 + ek;
  }
  if (bk && bk.beklenen) {
    out += `<rect x="72" y="${yy}" width="${width - 144}" height="190" rx="28" fill="${SURFACE}"/>`;
    out += T(108, yy + 56, `${bk.etiket || "Beklenti"}: beklenti ve gerçekleşme`, { size: 26, weight: 700, color: MUTED });
    out += T(108, yy + 130, `Beklenti ${bk.beklenen}`, { size: 44, weight: 800 });
    if (bk.gerceklesen) {
      out += T(width - 108, yy + 130, `Gerçekleşen ${bk.gerceklesen}`, { size: 44, weight: 800, color: ACCENT, anchor: "end" });
      if (bk.fark) out += T(width - 108, yy + 168, bk.fark, { size: 24, weight: 700, color: ACCENT, anchor: "end" });
    }
    yy += 230;
  }
  if (ai.ozet && yy < height - 260) {
    const satir = wrap(ai.ozet, 62);
    const sigan = Math.floor((height - 140 - yy) / 42);
    const goster = satir.slice(0, sigan);
    if (satir.length > sigan && goster.length) goster[goster.length - 1] = goster[goster.length - 1].replace(/[\s,.;:]*$/, "") + "…";
    goster.forEach((l, i) => { out += T(72, yy + 20 + i * 42, l, { size: 28, weight: 500, color: INK }); });
  }
  out += `<line x1="72" x2="${width - 72}" y1="${height - 96}" y2="${height - 96}" stroke="${LINE}" stroke-width="2"/>`;
  out += T(72, height - 50, bk && bk.kaynak ? `Kaynak: TÜİK · Beklenti: ${bk.kaynak}` : "Kaynak: TÜİK", { size: 20, weight: 500, color: FAINT });
  return out + "</svg>";
}

// ------------------------------------------------------------ haftalık özet kartı

export function weeklySvg(w, { width = 1080, height = 1350 } = {}) {
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  out += `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`;
  out += `<rect x="0" y="0" width="${width}" height="250" fill="${ACCENT}"/>`;
  out += `<circle cx="${width - 80}" cy="40" r="190" fill="#FFFFFF" opacity="0.06"/>`;
  out += `<circle cx="81" cy="91" r="9" fill="#FFFFFF"/>` + T(100, 100, "Veri Merkezi", { size: 28, weight: 800, color: "#FFFFFF" });
  out += T(72, 180, "Haftalık özet", { size: 60, weight: 800, color: "#FFFFFF", spacing: -1 });
  out += T(72, 222, w.aralik || "", { size: 28, weight: 600, color: "#FFFFFF" });
  let yy = 320;
  out += T(72, yy, "PİYASA VE GÖSTERGELER", { size: 22, weight: 800, color: FAINT, spacing: 2 });
  yy += 24;
  for (const r of (w.gostergeler || []).slice(0, 7)) {
    yy += 66;
    out += T(72, yy, r.ad, { size: 30, weight: 600, color: INK });
    out += T(width - 300, yy, r.deger, { size: 30, weight: 800, anchor: "end" });
    const col = r.yon > 0 ? ACCENT : r.yon < 0 ? BLUE : MUTED;
    out += T(width - 72, yy, r.degisim, { size: 26, weight: 700, color: col, anchor: "end" });
    out += tri(width - 100 - String(r.degisim).length * 15, yy - 2, r.yon, col, 18);
    out += `<line x1="72" x2="${width - 72}" y1="${yy + 24}" y2="${yy + 24}" stroke="${LINE}" stroke-width="2"/>`;
  }
  const blocks = [["BU HAFTA AÇIKLANANLAR", w.aciklananlar], ["MERKEZ BANKALARI", w.kararlar], ["GELECEK HAFTA", w.gelecek]];
  for (const [h, list] of blocks) {
    if (!list || !list.length || yy > height - 200) continue;
    yy += 84;
    out += T(72, yy, h, { size: 22, weight: 800, color: FAINT, spacing: 2 });
    for (const s of list.slice(0, 4)) {
      if (yy > height - 150) break;
      yy += 50;
      out += `<circle cx="80" cy="${yy - 9}" r="6" fill="${h === "MERKEZ BANKALARI" ? BLUE : ACCENT}"/>` + T(100, yy, s, { size: 28, weight: 500 });
    }
  }
  out += T(72, height - 50, "Kaynak: TCMB EVDS, FRED, Borsa İstanbul, TÜİK", { size: 20, weight: 500, color: FAINT });
  return out + "</svg>";
}

// React Native'de özel yazı tipleri ağırlık yerine ayrı ad ile yüklenir (Manrope_800ExtraBold gibi)
const RN_FONTS = { 500: 'Manrope_500Medium', 600: 'Manrope_600SemiBold', 700: 'Manrope_700Bold', 800: 'Manrope_800ExtraBold' };
export const forRN = (svg) => svg.replace(/font-family="Manrope" font-size="([\d.]+)" font-weight="(\d+)"/g, (_, sz, w) => `font-family="${RN_FONTS[w] || RN_FONTS[600]}" font-size="${sz}"`);
