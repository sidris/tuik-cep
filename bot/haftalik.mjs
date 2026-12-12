// Cuma 18:00 (İstanbul): haftalık özeti botun verisinden çizip Telegram'a gönderir; bildirim ve kutu kaydını bot yapar.
import crypto from "node:crypto";
import { weeklySvg } from "./render.js";
import { pngFromSvg } from "./cli.mjs";

const token = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
const base = (process.env.BOT_URL || "https://tuik-cep-bot.s-idrisoglu.workers.dev").replace(/\/$/, "");
const ids = String(process.env.TG_ALLOWED_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
const secret = crypto.createHash("sha256").update(`tuik-cep-webhook:${token}`).digest("hex").slice(0, 48);
const dry = process.argv.includes("--dry");

const r = await fetch(`${base}/haftalik-veri${dry ? "" : "?gonder=1"}`, { headers: { "x-kart": secret } });
if (!r.ok) throw new Error(`haftalık veri alınamadı: HTTP ${r.status}`);
const w = await r.json();
console.log("hafta:", w.aralik, "gösterge:", w.gostergeler.length, "açıklanan:", w.aciklananlar.length);
const png = await pngFromSvg(weeklySvg(w));
console.log("png bayt:", png.length);
if (dry) process.exit(0);
for (const id of ids) {
  const fd = new FormData();
  fd.append("chat_id", id);
  fd.append("caption", `📊 Haftalık özet · ${w.aralik}`);
  fd.append("photo", new Blob([png], { type: "image/png" }), "haftalik-ozet.png");
  const t = await (await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: "POST", body: fd })).json();
  console.log("telegram", id, t.ok ? "gönderildi" : t.description);
}
