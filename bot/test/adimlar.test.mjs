import assert from "node:assert/strict";
import { INDICATORS } from "../worker.js";
import { aracAdimi, akisli, adimci } from "../adimlar.js";

assert.deepEqual(aracAdimi("katalog_gostergesi", { id: "tufe" })[0], `${INDICATORS.find((d) => d.id === "tufe").ad} alınıyor`);
assert.equal(aracAdimi("evds_veri_gruplari")[1], "TCMB EVDS");
assert.equal(aracAdimi("katalog_gostergesi", { id: "yok" })[0], "Gösterge alınıyor");
const ist = (h = {}) => new Request("https://x/chat", { method: "POST", body: '{"a":1}', headers: h });
const is = async (r, adim) => { const b = adim("Yıllık TÜFE alınıyor", "TCMB EVDS"); await r.json(); b(); b(); adim("Eksik")(true); return Response.json({ yanit: "Şu: %30,08" }, { status: 201 }); };
// eski sürüm: başlık yoksa düz JSON
const d = await akisli(ist(), is); assert.equal(d.status, 201); assert.equal((await d.json()).yanit, "Şu: %30,08");
const oku = async (r) => { const t = await r.text(); assert.match(t, /^[\x00-\x7e]*$/); return t.trim().split("\n").map((x) => JSON.parse(x)); };
const l = await oku(await akisli(ist({ "x-akis": "1" }), is));
assert.deepEqual(l, [{ no: 1, metin: "Yıllık TÜFE alınıyor", kaynak: "TCMB EVDS" }, { no: 1, bitti: true }, { no: 2, metin: "Eksik" }, { no: 2, hata: true }, { durum: 201, govde: { yanit: "Şu: %30,08" } }]);
const h = await oku(await akisli(ist({ "x-akis": "1" }), async () => { throw new Error("x"); }));
assert.equal(h[0].durum, 502); assert.ok(h[0].govde.hata);
console.log("adım akışı testleri geçti");
