// GitHub Actions'ta görsel üretimi: SVG şablonlarını (render.js) resvg-wasm ve Manrope ile PNG'ye çevirir.
// Kullanım: node bot/cli.mjs kart|haftalik|grafik < veri.json > cikti.png
import fs from "node:fs";
import { createRequire } from "node:module";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { cardSvg, weeklySvg, chartSvg } from "./render.js";

const req = createRequire(import.meta.url);
export async function pngFromSvg(svg) {
  await initWasm(fs.readFileSync(req.resolve("@resvg/resvg-wasm/index_bg.wasm"))).catch((e) => { if (!/Already initialized/.test(String(e))) throw e; });
  const dir = req.resolve("@expo-google-fonts/manrope/package.json").replace("package.json", "");
  const fonts = ["500Medium/Manrope_500Medium.ttf", "600SemiBold/Manrope_600SemiBold.ttf", "700Bold/Manrope_700Bold.ttf", "800ExtraBold/Manrope_800ExtraBold.ttf"]
    .map((f) => new Uint8Array(fs.readFileSync(dir + f)));
  return new Resvg(svg, { font: { fontBuffers: fonts, defaultFontFamily: "Manrope", loadSystemFonts: false } }).render().asPng();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const kind = process.argv[2];
  const data = JSON.parse(fs.readFileSync(0, "utf8"));
  const svg = kind === "kart" ? cardSvg(data) : kind === "haftalik" ? weeklySvg(data) : chartSvg(data);
  process.stdout.write(Buffer.from(await pngFromSvg(svg)));
}
