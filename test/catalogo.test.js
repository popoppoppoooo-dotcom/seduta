const assert = require("node:assert/strict");
const test = require("node:test");
require("../programma.js");
const M = require("../motore.js");
const K = require("../catalogo.js");
const P = globalThis.PROGRAMMA;
const ALT = require("../alternative.json");
const es = (serie, extra = {}) => Object.assign({ serie: serie.map(([kg, rip, rir]) => ({ kg, rip, rir })) }, extra);
const sed = (data, sett, seduta, esercizi) => ({ id: data + seduta, data, sett, seduta, esercizi });
const chiavi = r => r.risultati.map(e => e.chiave);
// un martedì dentro il programma, a metà blocco
const W = P.settimane.find(w => !w.deload && !w.taper && w.n >= 3);
const MAR = (() => { const d = new Date(W.inizio + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
const LUN = W.inizio;

test("ogni esercizio del programma e ogni alternativa è nel catalogo", () => {
  for (const l of Object.keys(P.sedute)) for (const e of P.sedute[l].esercizi) assert.ok(K.di(e.id), e.id);
  for (const lista of Object.values(ALT)) for (const a of lista) assert.ok(K.di(a.id), a.id);
  // nessun id in due righe
  const visti = new Set();
  for (const e of K.tutti()) for (const id of [e.id, ...e.ids]) { assert.ok(!visti.has(id), id); visti.add(id); }
});

test("cercare un muscolo trova tutti i suoi esercizi, prima quelli in cui è principale", () => {
  const r = chiavi(K.cerca("spalle"));
  for (const k of ["spinta75", "lateraliManubri", "military", "arnold", "facePull"]) assert.ok(r.includes(k), k);
  assert.ok(!r.includes("lancioPallaMedica"), "«palla» non è «spalle»");
  const primi = K.cerca("spalle").risultati.slice(0, 15);
  assert.ok(primi.every(e => e.primari.some(m => ["spalle", "deltPost", "cuffia"].includes(m))));
  assert.ok(chiavi(K.cerca("gambe")).includes("legCurlSeduto"));
  assert.ok(chiavi(K.cerca("schiena")).includes("latMachine"));
});

test("nome approssimativo, numeri, errori di battitura e attrezzi", () => {
  assert.equal(chiavi(K.cerca("panca 75"))[0], "spinta75");
  assert.equal(chiavi(K.cerca("spinta manubri con panca a 75 gradi"))[0], "spinta75");
  assert.ok(chiavi(K.cerca("polpaci")).includes("polpacciSeduto"));
  const cavi = K.cerca("tricipiti cavo").risultati;
  assert.ok(cavi.length >= 3 && cavi.every(e => e.primari.includes("tricipiti")));
  const p = K.cerca("spalle xyzzy");
  assert.ok(p.parziale && p.risultati.length, "se una parola non c'è, i più vicini");
});

test("dolori dal testo: zone e muscoli, non le parole generiche", () => {
  assert.deepEqual(K.doloriDaTesto("mi fa male il ginocchio destro"), ["ginocchio"]);
  assert.deepEqual(K.doloriDaTesto("spalla sinistra"), ["spalla"]);
  assert.deepEqual(K.doloriDaTesto("bicipite"), ["m:bicipiti"]);
  assert.deepEqual(K.doloriDaTesto("lombare"), ["schiena"]);
  assert.deepEqual(K.doloriDaTesto("gambe stanche"), []);
  assert.equal(K.rischio(K.di("A.squat"), ["ginocchio"]), 2);
  assert.equal(K.rischio(K.di("B.panca"), ["ginocchio"]), 0);
  assert.equal(K.rischio(K.di("B.curl"), ["m:bicipiti"]), 2);
});

test("range: si tiene l'originale se ha senso, altrimenti il più vicino sensato", () => {
  assert.deepEqual(M.adattaRange([8, 12], [6, 12]), [8, 12]);
  assert.deepEqual(M.adattaRange([10, 15], [6, 12]), [10, 12]);
  assert.deepEqual(M.adattaRange([6, 8], [12, 20]), [12, 15]);
  assert.deepEqual(M.adattaRange([3, 5], [6, 12]), [6, 9]);
  assert.deepEqual(M.adattaRange([15, 20], [3, 8]), [3, 8]);
  // trazioni 4-6 → spinta a 75° (6-12): il bordo vicino, non quello opposto
  assert.deepEqual(M.adattaRange([4, 6], [6, 12]), [6, 9]);
});

// come fa app.js: id dell'alternativa se c'è, altrimenti "cat.*"
const altDi = (e, extra) => Object.assign({ id: e.ids.find(id => id.startsWith("alt.")) || e.id, nome: e.nome, inc: e.inc, storiaIds: [e.id, ...e.ids], rangeSensato: e.range, corpo: e.tipo === "c" }, extra);
const defDi = id => Object.values(P.sedute).flatMap(s => s.esercizi).find(e => e.id === id);

test("sostituto: serie e riserva dell'originale, carico dallo storico di qualsiasi id dello stesso esercizio", () => {
  const sto = [sed(LUN, W.n, "A", { "alt.latPresaNeutra": es([[45, 11, 3], [45, 10, 2]], { range: [10, 12] }) })];
  const orig = defDi("B.lat");
  const pO = M.pianoSeduta(P, "B", MAR, sto, {}).esercizi.find(e => e.def.id === "B.lat");
  const p = M.pianoAlternativa(P, orig, altDi(K.di("alt.latPresaNeutra")), MAR, sto, MAR);
  assert.equal(p.rip.length, pO.rip.length);
  assert.deepEqual(p.rir, pO.rir);
  assert.ok(p.kg >= 45, "carico ritrovato: " + p.kg);
  assert.equal(p.def.alPostoDi, "B.lat");
  // spinta a 75° mai fatta: carico da trovare
  const q = M.pianoAlternativa(P, orig, altDi(K.di("cat.spinta75")), MAR, [], MAR);
  assert.equal(q.kg, null);
  assert.equal(q.def.id, "cat.spinta75");
});

test("sostituto mai fatto: carico stimato da quello del programma, range adattato", () => {
  const e = K.di("cat.lateraliManubri"), d = defDi("A.laterali");
  const p = M.pianoAlternativa(P, defDi("A.squat"), altDi(e, { kgBase: { kg: d.kg, range: d.range } }), MAR, [], MAR);
  assert.ok(p.range[0] >= e.range[0] && p.range[1] <= e.range[1], "range " + p.range);
  assert.ok(p.kg > 0 && p.kg <= d.kg + 2, "kg " + p.kg);
  assert.match(p.motivo, /invece di/);
  // corpo libero mai zavorrato: niente carico
  const c = M.pianoAlternativa(P, defDi("B.lat"), altDi(K.di("cat.trazioniPiedi")), MAR, [], MAR);
  assert.equal(c.kg, 0);
});

test("ginocchio: A è da evitare, B no; in A gli esercizi per le gambe vanno sostituiti o saltati", () => {
  const ds = ["ginocchio"];
  const pA = M.pianoSeduta(P, "A", MAR, [], {}), pB = M.pianoSeduta(P, "B", MAR, [], {});
  assert.ok(K.impatto(pA, ds).quota > 0.4);
  assert.ok(K.impatto(pB, ds).quota <= 0.15);
  const voci = pA.esercizi.map(e => ({ id: e.def.id, nome: e.def.nome, serie: e.rip.length }));
  const prop = K.propostaDolore(voci, ds, {});
  const squat = prop.find(p => p.id === "A.squat");
  assert.equal(squat.livello, 2);
  assert.notEqual(squat.scelta, "tieni");
  for (const p of prop) for (const o of p.opzioni) assert.ok(K.rischio(o.e, ds) < 2, o.e.nome);
  assert.equal(K.rischio(K.tutti().find(e => e.chiave === squat.scelta), ds), 0, "il sostituto proposto non tocca la zona");
  // il leg curl carica poco il ginocchio: si tiene
  const lc = prop.find(p => p.id === "A.legcurl");
  if (lc) assert.equal(lc.scelta, "tieni");
  // gli esercizi che non toccano la zona non compaiono
  assert.ok(!prop.some(p => p.id === "A.trazioni"));
});

test("volume della settimana: conta fatte, previste e oggi; i riempitivi non caricano la zona", () => {
  const sto = [sed(LUN, W.n, "A", { "A.squat": es([[80, 5, 2], [80, 5, 2], [80, 5, 2]]) })];
  const v = K.volumeSettimana(P, M, sto, MAR, [], "B");
  assert.equal(v.fatte.quadricipiti, 3);
  assert.ok(v.programma.petto > 0 && v.previste.quadricipiti > 0);
  const r = K.riempitivi(["ginocchio"], { mancano: v.mancano });
  assert.ok(r.length >= 1 && r.length <= 3);
  for (const x of r) assert.equal(K.rischio(x.e, ["ginocchio"]), 0, x.e.nome);
});

test("foto: ogni foto indicata esiste in img/, e ce l'hanno tutti gli esercizi del programma", () => {
  const fs = require("node:fs"), path = require("node:path");
  for (const e of K.tutti().filter(e => e.foto))
    for (const n of [0, 1]) assert.ok(fs.existsSync(path.join(__dirname, "..", "img", `${e.foto}-${n}.jpg`)), `${e.chiave}: manca ${e.foto}-${n}.jpg`);
  for (const l of Object.keys(globalThis.PROGRAMMA.sedute))
    for (const x of globalThis.PROGRAMMA.sedute[l].esercizi) assert.ok((K.di(x.id) || {}).foto, `${x.id} senza foto`);
  assert.equal(K.di("cat.crociCaviBasso").foto, "Low_Cable_Crossover");
});
