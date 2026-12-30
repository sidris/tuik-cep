import assert from "node:assert/strict";
import { INDICATORS, CB_MEETINGS, PPK_DECISIONS } from "../worker.js";
import { seriSorulari, ppkSorulari, tohum, soruHavuzu } from "../yarisma.js";

const D = (id) => INDICATORS.find((d) => d.id === id);
const pct = (d) => (v) => `%${v.toFixed(d).replace(".", ",")}`;
const ay = (v) => v.map((x, i) => [`2026-${String(12 - v.length + i).padStart(2, "0")}-01`, x]);
const q = { id: "issizlik", ad: "İşsizlik", onem: 5, f: pct(1), soru: "{d} işsizlik oranı kaç oldu?", yon: "{d} işsizlik ne yaptı?" };
let [a, b] = seriSorulari(q, D("issizlik"), ay([8.2, 7.9, 8.5, 8.4, 9.3]), "2026-12-31", true);
assert.equal(a.soru, "Kasım’da işsizlik oranı kaç oldu?");
assert.equal(a.secenekler[a.dogru], "%9,3");
assert.equal(new Set(a.secenekler).size, 3);
assert.ok(a.secenekler.includes("%8,4") && a.yeni);
assert.deepEqual([b.secenekler[b.dogru], b.onceki.deger], ["Arttı", "%8,4"]);
// ekranda aynı görünen değer yön sorusu olmaz, şık olarak da iki kez çıkmaz
const s = seriSorulari(q, D("issizlik"), ay([8.2, 9.31, 8.5, 9.3]), "x");
assert.equal(seriSorulari(q, D("issizlik"), ay([8.2, 8.5, 9.31, 9.3]), "x").length, 1);
assert.equal(new Set(s[0].secenekler).size, 3);
assert.equal(seriSorulari(q, D("issizlik"), ay([9.3, 9.3, 9.3, 9.3]), "x").length, 0);
// işaretli seri: aylık değişimin kendisi
assert.equal(seriSorulari({ ...q, soru: null, isaret: true }, D("sanayi"), ay([1, -1, 2.2, 0.5]), "x")[0].dogru, 0);
assert.equal(seriSorulari({ ...q, soru: null, isaret: true }, D("sanayi"), ay([1, -1, 2.2, -0.5]), "x")[0].dogru, 1);
const c = seriSorulari({ ...q, yon: null }, D("gsyh_yillik"), [["2025-10-01", 3], ["2026-01-01", 2], ["2026-04-01", 4], ["2026-07-01", 3.5]], "x")[0];
assert.equal(c.soru, "3. çeyrekte işsizlik oranı kaç oldu?");

// yakın değerler şık olmaz; durağan seride aralık daralır ama soru yine çıkar
const g = { ...q, yon: null, ara: 1 };
assert.deepEqual(seriSorulari(g, D("issizlik"), ay([88, 87, 85.5, 85.7, 85.6]), "x")[0].secenekler, ["%85,6", "%87,0", "%88,0"]);
assert.equal(seriSorulari(g, D("issizlik"), ay([85.3, 85.5, 85.7, 85.6]), "x")[0].secenekler.length, 3);

const p = ppkSorulari(PPK_DECISIONS, CB_MEETINGS, Date.parse("2026-12-31T10:00:00Z"));
assert.deepEqual([p[0].secenekler, p[0].dogru], [["%35", "%36", "%37"], 1]);
assert.deepEqual([p[1].secenekler, p[1].dogru], [["21 Ocak", "18 Mart", "22 Nisan"], 0]);
assert.equal(tohum("a"), tohum("a"));
assert.notEqual(tohum("a"), tohum("b"));
// kaynak yanıt vermese de havuz çökmez
const f = globalThis.fetch; globalThis.fetch = async () => { throw new Error("ağ yok"); };
assert.equal((await soruHavuzu({}, new Date("2026-12-31T10:00:00Z"))).sorular.length, 2);
globalThis.fetch = f;
console.log("bilgi yarışması testleri geçti");
