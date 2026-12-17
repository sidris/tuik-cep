// Telegram Mini App: sohbetin içinde açılan etkileşimli göstergeler ve grafik sayfası.
// Veriler /mini/api/* uçlarından, Telegram'ın imzaladığı initData ile alınır.

export const MINI_HTML = `<!DOCTYPE html>
<html lang="tr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>Veri Merkezi</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&display=swap" rel="stylesheet">
<style>
:root{--bg:#fff;--surface:#F4F5F2;--raised:#fff;--text:#121417;--muted:#6E737B;--faint:#A5AAB1;--line:#E8E9E5;--accent:#D50032;--blue:#2F6FD0}
.dark{--bg:#0E0F11;--surface:#1A1C1F;--raised:#24272B;--text:#F1F2F3;--muted:#A0A5AD;--faint:#6B7078;--line:#272A2E;--accent:#FF3B66}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:var(--bg);color:var(--text);font-family:Manrope,system-ui,sans-serif;font-variant-numeric:tabular-nums}
.wrap{padding:18px 18px 40px}
h1{font-size:30px;font-weight:800;letter-spacing:-.6px;margin:6px 0 2px}
.sub{color:var(--muted);font-size:13px;font-weight:500}
.seg{display:flex;background:var(--surface);border-radius:999px;padding:4px;margin:16px 0 14px}
.seg button{flex:1;border:0;background:transparent;color:var(--muted);font:600 14px Manrope;padding:9px;border-radius:999px}
.seg button.on{background:var(--raised);color:var(--text);font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,.06)}
.ppk{background:var(--accent);color:#fff;border-radius:24px;padding:16px 18px;margin-bottom:10px}
.ppk .l{opacity:.85;font-size:13px;font-weight:600}.ppk .v{font-size:36px;font-weight:800;letter-spacing:-1px}
.ppk .m{opacity:.85;font-size:13px}
.ppk .ust{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.ppk .ae{text-align:right}.ppk .ae .v{font-size:26px;letter-spacing:-.5px;margin-top:6px}
.row{display:flex;align-items:center;gap:10px;padding:14px 2px;border-bottom:1px solid var(--line)}
.row .n{flex:1;min-width:0}.row .n b{display:block;font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .n span{color:var(--muted);font-size:12px}
.row .r{text-align:right}.row .r b{display:block;font-size:15px;font-weight:800}.row .r span{font-size:12px;font-weight:700}
.up{color:var(--accent)}.down{color:var(--blue)}.flat{color:var(--muted)}
.back{border:0;background:var(--surface);color:var(--text);width:40px;height:40px;border-radius:20px;font-size:20px}
.panel{background:var(--raised);border:1px solid var(--line);border-radius:22px;padding:14px;margin-top:14px}
.hv{font-size:28px;font-weight:800;letter-spacing:-.5px}.hd{color:var(--muted);font-size:12px;font-weight:600}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:6px 0;font-size:12px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:5px;margin-right:5px;vertical-align:-1px}
.chips{display:flex;background:var(--surface);border-radius:999px;padding:3px;margin-top:12px}
.chips button{flex:1;border:0;background:transparent;color:var(--muted);font:600 12px Manrope;padding:7px;border-radius:999px}
.chips button.on{background:var(--raised);color:var(--text);font-weight:700}
.ax{display:flex;justify-content:space-between;color:var(--muted);font-size:11px;margin-top:6px}
svg{display:block;touch-action:pan-y}
.draw{stroke-dasharray:var(--len);stroke-dashoffset:var(--len);animation:d .8s cubic-bezier(.33,1,.68,1) forwards}
.fade{opacity:0;animation:f .4s .5s forwards}
@keyframes d{to{stroke-dashoffset:0}}@keyframes f{to{opacity:1}}
.note{color:var(--faint);font-size:12px;line-height:1.45;margin-top:10px}
.csv{display:block;width:100%;margin-top:12px;border:1px solid var(--line);background:var(--raised);color:var(--text);font:700 13px Manrope;padding:12px;border-radius:14px}
.csv:disabled{opacity:.6}
.esli{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:0 0 12px;padding:12px 14px;border-radius:14px;background:var(--surface);color:var(--text);border:0;width:100%;font:600 13px Manrope;text-align:left}
.esli b{font:800 18px Manrope;font-variant-numeric:tabular-nums}
.esli span{color:var(--muted);font-weight:600;font-size:12px}
.err{color:var(--accent);font-size:14px;margin-top:20px}
table{width:100%;border-collapse:collapse;margin-top:14px;font-size:13px}
th{color:var(--muted);font-weight:600;text-align:right;padding:8px 6px;border-bottom:1px solid var(--line)}th:first-child,td:first-child{text-align:left}
td{text-align:right;padding:9px 6px;border-bottom:1px solid var(--line);font-weight:600}td:first-child{color:var(--muted);font-weight:500}
</style></head><body><div class="wrap" id="app"><p class="sub">Yükleniyor…</p></div>
<script>
const tg = window.Telegram && Telegram.WebApp;
if (tg) { tg.ready(); tg.expand(); if (tg.colorScheme === 'dark') document.documentElement.classList.add('dark'); }
const Q = new URLSearchParams(location.search);
const PAL = () => [getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), '#2F6FD0', '#1F9D74', '#E08A00', '#7A5AE0'];
const AY = ['Oca','Şub','Mar','Nis','May','Haz','Tem','Ağu','Eyl','Eki','Kas','Ara'];
const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.firstElementChild; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v, b) => { const d = b === 'TL' ? 4 : Math.abs(v) >= 1000 ? 1 : 2; const s = Number(v).toLocaleString('tr-TR', { minimumFractionDigits: b ? Math.min(d, 2) : 0, maximumFractionDigits: d }); return b === '%' ? '%' + s : b ? s + ' ' + b : s; };
const lab = (iso, m) => { const [y, mo, d] = iso.split('-'); return m === 'c' ? y + '-Ç' + (Math.floor((+mo - 1) / 3) + 1) : m ? AY[+mo - 1] + ' ' + y.slice(2) : d + '.' + mo + '.' + y.slice(2); };
const eksenT = (lo, hi, h = 4) => { const sp = hi - lo; if (!(sp > 0)) return { t: [lo], d: 0 }; const raw = sp / h, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p, st = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; const t = []; for (let k = Math.ceil(lo / st - 1e-9); k * st <= hi + st * 1e-9; k++) t.push(k * st || 0); return { t, d: Math.max(0, Math.min(4, -Math.floor(Math.log10(st) + 1e-9))) }; };
const eksenE = (v, d, b) => { const a = Math.abs(v); const s = a >= 1e6 ? (v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' mn' : a >= 1e4 && d === 0 ? (v / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' bin' : v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d }); return b === '%' ? '%' + s : s; };
const ceyrekMi = (ds) => ds.length > 1 && ds.every((d) => /-(01|04|07|10)-01$/.test(d)) && ds.slice(1).every((d, i) => (Date.parse(d) - Date.parse(ds[i])) / 864e5 > 80);
const tick = () => { try { tg && tg.HapticFeedback.selectionChanged(); } catch (e) {} };
async function api(p) {
  const r = await fetch(p, { headers: { 'x-init-data': tg ? tg.initData : '' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.hata || 'HTTP ' + r.status);
  return j;
}
function smooth(p) {
  const n = p.length; if (n < 2) return ''; if (n === 2) return 'M' + p[0] + 'L' + p[1];
  const dx = [], m = []; for (let i = 0; i < n - 1; i++) { dx.push(p[i + 1][0] - p[i][0]); m.push(dx[i] ? (p[i + 1][1] - p[i][1]) / dx[i] : 0); }
  const t = [m[0]]; for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2); t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) { if (!m[i]) { t[i] = t[i + 1] = 0; continue; } const a = t[i] / m[i], b = t[i + 1] / m[i], h = a * a + b * b; if (h > 9) { const k = 3 / Math.sqrt(h); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; } }
  let d = 'M' + p[0][0].toFixed(1) + ',' + p[0][1].toFixed(1);
  for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += 'C' + (p[i][0] + h).toFixed(1) + ',' + (p[i][1] + t[i] * h).toFixed(1) + ' ' + (p[i + 1][0] - h).toFixed(1) + ',' + (p[i + 1][1] - t[i + 1] * h).toFixed(1) + ' ' + p[i + 1][0].toFixed(1) + ',' + p[i + 1][1].toFixed(1); }
  return d;
}
function spark(v, col) {
  if (v.length < 2) return ''; const w = 86, h = 30, mn = Math.min(...v), mx = Math.max(...v), s = mx - mn || 1;
  return '<svg width="' + w + '" height="' + h + '"><polyline fill="none" stroke="' + col + '" stroke-width="2" stroke-linejoin="round" points="' + v.map((x, i) => (i / (v.length - 1) * w).toFixed(1) + ',' + (h - 3 - (x - mn) / s * (h - 6)).toFixed(1)).join(' ') + '"/></svg>';
}
// Etkileşimli grafik: chart = {labels, dates?, series:[{label,data}], type, birim}
function chartEl(chart) {
  const el = $('<div><div style="display:flex;justify-content:space-between;align-items:flex-end"><div class="hv"></div><div class="hd"></div></div><div class="legend"></div><div class="plot"></div><div class="ax"></div><div class="chips"></div></div>');
  const dates = chart.dates && chart.dates.length === chart.labels.length ? chart.dates : null;
  const monthly = dates && dates.every((d) => d.endsWith('-01')) ? (ceyrekMi(dates) ? 'c' : true) : false;
  const span = dates ? (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 864e5 : 0;
  const P = [['1A', 31], ['6A', 183], ['1Y', 366], ['5Y', 1830], ['Tümü', 1e6]].filter(([k, d]) => k === 'Tümü' || (d < span * 0.9 && !(monthly && d < 100)));
  let per = chart.tablo ? 'Tümü' : dates && P.length > 1 ? (P.some((p) => p[0] === '1Y') ? '1Y' : 'Tümü') : 'Tümü';
  const pal = PAL();
  function draw() {
    let st = 0;
    if (dates && per !== 'Tümü') { const d = P.find((p) => p[0] === per)[1]; const from = new Date(Date.parse(dates[dates.length - 1]) - d * 864e5).toISOString().slice(0, 10); st = Math.max(0, Math.min(dates.findIndex((x) => x >= from), dates.length - 2)); }
    const labels = dates ? dates.slice(st).map((d) => lab(d, monthly)) : chart.labels;
    const ser = chart.series.slice(0, 5).map((s) => ({ ...s, data: s.data.slice(st) }));
    const n = labels.length, W = el.querySelector('.plot').clientWidth || 340, H = 226, R = W - 4, T = 22, B = H - 24;
    const all = ser.flatMap((s) => s.data).filter((v) => v != null);
    let lo = Math.min(...all), hi = Math.max(...all); if (chart.type === 'bar') { lo = Math.min(0, lo); hi = Math.max(0, hi); } if (lo === hi) { lo--; hi++; }
    const pd = (hi - lo) * 0.08; if (chart.type !== 'bar') lo -= pd * 2; hi += pd;
    const tk = eksenT(lo, hi), tkE = tk.t.map((v) => eksenE(v, tk.d, chart.birim)), L = Math.max(...tkE.map((e) => e.length)) * 6 + 8;
    const x = (i) => L + (n <= 1 ? (R - L) / 2 : i * (R - L) / (n - 1)), y = (v) => T + (B - T) - (v - lo) / (hi - lo) * (B - T);
    let svg = '<svg width="' + W + '" height="' + H + '"><defs><linearGradient id="gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + pal[0] + '" stop-opacity=".22"/><stop offset="1" stop-color="' + pal[0] + '" stop-opacity="0"/></linearGradient></defs>';
    tk.t.forEach((v, i) => { const yy = y(v); svg += '<line x1="' + L + '" x2="' + R + '" y1="' + yy + '" y2="' + yy + '" stroke="var(--line)" stroke-dasharray="2,5"/><text x="' + (L - 6) + '" y="' + (yy + 3.5) + '" font-size="10" fill="var(--muted)" text-anchor="end" style="font-variant-numeric:tabular-nums">' + esc(tkE[i]) + '</text>'; });
    if (chart.type === 'bar') {
      const bw = Math.max(2, (R - L) / n * .62);
      ser[0].data.forEach((v, i) => { if (v == null) return; svg += '<rect class="b" data-i="' + i + '" x="' + (x(i) - bw / 2) + '" y="' + Math.min(y(v), y(0)) + '" width="' + bw + '" height="' + Math.max(1, Math.abs(y(v) - y(0))) + '" rx="2" fill="var(--muted)" opacity=".38"/>'; });
    } else {
      ser.forEach((s, si) => {
        const p = []; s.data.forEach((v, i) => { if (v != null) p.push([x(i), y(v)]); });
        const d = smooth(p); const len = p.reduce((a, q, i) => i ? a + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0, 0) * 1.1 + 10;
        if (ser.length === 1 && p.length > 1) svg += '<path class="fade" d="' + d + 'L' + p[p.length - 1][0] + ',' + B + 'L' + p[0][0] + ',' + B + 'Z" fill="url(#gr)"/>';
        svg += '<path class="draw" style="--len:' + len + '" d="' + d + '" fill="none" stroke="' + pal[si] + '" stroke-width="' + (si ? 2 : 2.5) + '" stroke-linecap="round" stroke-linejoin="round"/>';
      });
    }
    // x ekseni: eşit aralıklı tarih etiketleri
    const lw = Math.max(...labels.map((t) => String(t || '').length)) * 6.2 + 16;
    const nT = Math.max(2, Math.min(5, Math.floor((R - L) / lw) + 1));
    const adim = Math.max(1, Math.ceil((n - 1) / (nT - 1)));
    const xi = []; for (let i = 0; i < n - 1; i += adim) xi.push(i);
    if (xi.length > 1 && (n - 1 - xi[xi.length - 1]) * (R - L) / Math.max(1, n - 1) < lw) xi.pop();
    xi.push(n - 1);
    // Kenara yaslanan etiketler kayabilir: yerleşimden sonra çakışan ara etiketi at (son etiket hep kalır)
    const xp = (i) => { const yar = String(labels[i] || '').length * 3.1; return Math.max(L + yar, Math.min(R - yar, x(i))); };
    const tut = [];
    xi.forEach((i, j) => { if (j === xi.length - 1) { while (tut.length > 1 && xp(i) - xp(tut[tut.length - 1]) < lw - 10) tut.pop(); tut.push(i); } else if (!tut.length || xp(i) - xp(tut[tut.length - 1]) >= lw - 10) tut.push(i); });
    tut.forEach((i) => { svg += '<text x="' + xp(i) + '" y="' + (H - 6) + '" font-size="10.5" fill="var(--muted)" text-anchor="middle">' + esc(String(labels[i] || '')) + '</text>'; });
    // en yüksek / en düşük: grafiğin içinde, ilgili noktanın yanında
    { const d0 = ser[0].data; let ia = -1, ib = -1; d0.forEach((v, i) => { if (v == null) return; if (ia < 0 || v > d0[ia]) ia = i; if (ib < 0 || v < d0[ib]) ib = i; });
      if (ia >= 0 && ib >= 0 && ia !== ib) {
        const not = (i, metin, ust) => { const px = x(i), an = px < L + 60 ? 'start' : px > R - 60 ? 'end' : 'middle'; const v = d0[i]; const yy = ust ? y(v) - 9 : chart.type === 'bar' && v >= 0 ? y(v) - 9 : y(v) + 17; svg += '<text x="' + px + '" y="' + yy + '" font-size="10.5" font-weight="700" fill="var(--muted)" text-anchor="' + an + '" style="paint-order:stroke;stroke:var(--raised);stroke-width:3px">' + metin + ' ' + esc(fmt(v, chart.birim)) + '</text>'; };
        not(ia, 'en yüksek', true); not(ib, 'en düşük', false);
      } }
    svg += '<line class="cx" y1="' + (T - 4) + '" y2="' + B + '" stroke="var(--text)" stroke-opacity=".35" style="display:none"/><g class="dots"></g></svg>';
    el.querySelector('.plot').innerHTML = svg;
    const s0 = ser[0].data; let li = s0.length - 1; while (li > 0 && s0[li] == null) li--;
    const show = (i, active) => {
      const multi = ser.length > 1;
      el.querySelector('.hv').textContent = multi ? '' : (s0[i] != null ? fmt(s0[i], chart.birim) : '');
      el.querySelector('.hd').textContent = labels[i] || '';
      el.querySelector('.legend').innerHTML = multi ? ser.map((s, si) => '<span><i style="background:' + pal[si] + '"></i>' + esc(s.label) + (s.data[i] != null ? '  ' + fmt(s.data[i], chart.birim) : '') + '</span>').join('') : '';
      const cx = el.querySelector('.cx'), g = el.querySelector('.dots');
      if (active) { cx.setAttribute('x1', x(i)); cx.setAttribute('x2', x(i)); cx.style.display = ''; } else cx.style.display = 'none';
      g.innerHTML = chart.type === 'bar' ? '' : ser.map((s, si) => s.data[i] == null ? '' : '<circle cx="' + x(i) + '" cy="' + y(s.data[i]) + '" r="' + (active ? 5 : 4) + '" fill="' + pal[si] + '" stroke="var(--raised)" stroke-width="2"/>').join('');
      el.querySelectorAll('.b').forEach((b) => { const on = +b.dataset.i === i; b.setAttribute('fill', on ? pal[0] : 'var(--muted)'); b.setAttribute('opacity', on ? 1 : .38); });
    };
    show(li, false);
    const sv = el.querySelector('svg'); let last = -1;
    const pick = (e) => { const r = sv.getBoundingClientRect(); const i = Math.max(0, Math.min(n - 1, Math.round((e.clientX - r.left - L) / (R - L) * (n - 1)))); if (i !== last) { last = i; tick(); show(i, true); } };
    sv.onpointerdown = (e) => { sv.setPointerCapture(e.pointerId); pick(e); }; sv.onpointermove = (e) => { if (e.buttons || e.pointerType === 'touch') pick(e); };
    sv.onpointerup = sv.onpointercancel = () => { last = -1; show(li, false); };
    el.querySelector('.ax').style.display = 'none';
    el.querySelector('.chips').style.display = P.length > 1 && dates ? '' : 'none';
    el.querySelector('.chips').innerHTML = P.map(([k]) => '<button class="' + (k === per ? 'on' : '') + '">' + k + '</button>').join('');
    el.querySelectorAll('.chips button').forEach((b) => b.onclick = () => { tick(); per = b.textContent; draw(); });
  }
  requestAnimationFrame(draw);
  return el;
}
const app = document.getElementById('app');
let DATA = null, GRUP = 'tr';
const cardChart = (k) => k.gecmis && k.gecmis.t.length > 1 ? { labels: k.gecmis.t, dates: k.gecmis.t, series: [{ label: k.ad, data: k.gecmis.v }], type: 'line', birim: k.birim || undefined } : { ...k.grafik, birim: k.birim || undefined };
function list() {
  if (tg) tg.BackButton.hide();
  const ks = DATA.kartlar.filter((k) => (k.grup || 'tr') === GRUP);
  const u = new Date(DATA.guncelleme);
  app.innerHTML = '<h1>Göstergeler</h1><div class="sub">' + String(u.getHours()).padStart(2, '0') + ':' + String(u.getMinutes()).padStart(2, '0') + ' itibarıyla</div>' +
    '<div class="seg"><button data-g="tr" class="' + (GRUP === 'tr' ? 'on' : '') + '">Türkiye</button><button data-g="dunya" class="' + (GRUP === 'dunya' ? 'on' : '') + '">Dünya</button></div>';
  app.querySelectorAll('.seg button').forEach((b) => b.onclick = () => { tick(); GRUP = b.dataset.g; list(); });
  if (GRUP === 'tr' && DATA.ppk) {
    const p = DATA.ppk; const s = p.sonraki ? new Date(p.sonraki) : null;
    const ae = p.ana_egilim ? '<div class="ae"><div class="l">Ana eğilim (yıllık.)</div><div class="v">%' + Number(p.ana_egilim.deger).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '</div><div class="m">' + esc(p.ana_egilim.tarih) + '</div></div>' : '';
    app.append($('<div class="ppk"><div class="ust"><div><div class="l">Politika faizi</div><div class="v">%' + fmt(p.faiz) + '</div></div>' + ae + '</div><div class="m">' + (s ? 'Sonraki PPK: ' + s.getDate() + ' ' + ['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'][s.getMonth()] : '') + (p.beklenti ? ' · anket beklentisi %' + fmt(p.beklenti.deger) : '') + '</div></div>'));
  }
  const pal = PAL();
  ks.forEach((k) => {
    const c = k.degisim.yon > 0 ? 'up' : k.degisim.yon < 0 ? 'down' : 'flat';
    const r = $('<div class="row"><div class="n"><b>' + esc(k.ad) + '</b><span>' + esc(k.tarih) + ' · ' + esc(k.kaynak || 'TCMB EVDS') + '</span></div>' + spark(k.grafik.series[0].data.filter((v) => v != null), k.degisim.yon < 0 ? '#2F6FD0' : pal[0]) + '<div class="r"><b>' + esc(k.deger) + '</b><span class="' + c + '">' + (k.degisim.yon > 0 ? '▲ ' : k.degisim.yon < 0 ? '▼ ' : '') + esc(k.degisim.metin) + '</span></div></div>');
    r.onclick = () => { tick(); detail(k); };
    app.append(r);
  });
}
function csvBtn(q) {
  const b = $('<button class="csv">⬇︎ CSV olarak sohbete gönder</button>');
  b.onclick = async () => {
    tick(); b.disabled = true; b.textContent = 'Hazırlanıyor…';
    try {
      const r = await api('/mini/api/csv?' + q);
      b.textContent = '✓ Sohbete gönderildi (' + r.satir + ' satır)';
      if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
    } catch (e) { b.textContent = (e && e.message) || 'Gönderilemedi'; b.disabled = false; }
  };
  return b;
}
function detail(k) {
  if (tg) { tg.BackButton.show(); tg.BackButton.onClick(() => { tg.BackButton.offClick(); list(); }); }
  app.innerHTML = '';
  if (!tg) { const b = $('<button class="back">‹</button>'); b.onclick = list; app.append(b); }
  app.append($('<h1>' + esc(k.ad) + '</h1>'), $('<div class="sub">' + esc(k.tarih) + ' · ' + esc(k.degisim.metin) + ' ' + esc(k.degisim.kiyas) + (k.degisim30 ? ' · ' + esc(k.degisim30.kiyas) + ' ' + esc(k.degisim30.metin) : '') + '</div>'));
  if (k.esli) {
    const e = $('<button class="esli"><div>' + esc(k.esli.ad) + '<br><span>' + esc(k.esli.tarih) + (k.esli.degisim ? ' · ' + esc(k.esli.degisim) : '') + '</span></div><b>' + esc(k.esli.deger) + ' ›</b></button>');
    e.onclick = () => { const o = DATA && DATA.kartlar.find((x) => x.id === k.esli.id); if (o) { tick(); detail(o); } };
    app.append(e);
  }
  const p = $('<div class="panel"></div>'); p.append(chartEl(cardChart(k))); app.append(p);
  if (k.id) app.append(csvBtn('id=' + encodeURIComponent(k.id)));
  app.append($('<div class="note">' + esc(k.not || '') + (k.not ? '<br>' : '') + 'Kaynak: ' + esc(k.kaynak || 'TCMB EVDS') + ' (' + esc(k.kod) + ') · Grafiğin üzerinde parmağını kaydırarak gezebilirsin.</div>'));
}
(async () => {
  try {
    if (Q.get('c')) {
      const c = await api('/mini/api/grafik?c=' + encodeURIComponent(Q.get('c')));
      app.innerHTML = '<h1 style="font-size:22px">' + esc(c.title || 'Grafik') + '</h1><div class="sub">Kaynak: ' + esc(c.kaynak_adi || 'TCMB EVDS') + (c.kaynak ? ' (' + esc(c.kaynak) + ')' : '') + '</div>';
      const p = $('<div class="panel"></div>'); p.append(chartEl(c)); app.append(p);
      app.append(csvBtn('c=' + encodeURIComponent(Q.get('c'))));
      app.append($('<div class="note">Grafiğin üzerinde parmağını kaydırarak tarih tarih gezebilirsin.</div>'));
      if (c.tablo && c.tablo.satirlar.length) {
        app.append($('<table><thead><tr>' + c.tablo.basliklar.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
          c.tablo.satirlar.map((r) => '<tr>' + r.map((x, j) => '<td' + (j === r.length - 1 && /^[+−]/.test(x) ? ' class="' + (x[0] === '+' ? 'up' : 'down') + '"' : '') + '>' + esc(x) + '</td>').join('') + '</tr>').join('') + '</tbody></table>'));
        if (c.tablo.not) app.append($('<div class="note">' + esc(c.tablo.not) + '</div>'));
      }
      return;
    }
    DATA = await api('/mini/api/gostergeler');
    const g = Q.get('g') && DATA.kartlar.find((k) => k.id === Q.get('g'));
    if (g) { GRUP = g.grup || 'tr'; detail(g); } else list();
  } catch (e) {
    app.innerHTML = '<h1>Veri Merkezi</h1><div class="err">' + esc(e.message) + '</div><div class="note">Bu sayfa yalnızca Telegram içinden, yetkili hesapla açılır.</div>';
  }
})();
</script></body></html>`;
