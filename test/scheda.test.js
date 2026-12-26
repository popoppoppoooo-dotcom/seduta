// Scheda propria: lettura del testo incollato e programma che ne esce.
const assert = require("node:assert/strict");
const test = require("node:test");
require("../programma.js");
const M = require("../motore.js"), K = require("../catalogo.js"), X = require("../scheda.js"), G = require("../drive.js"), A = require("../andamento.js");
const riga = t => X.leggiRiga(K, t);
const T = `Giorno A - Petto
1. Panca piana 4x8 60kg rec 2'
2) Panca manubri 3 x 8-10 18,5 kg
Squat 3x8 40kg

Schiena
Lat machine
3x10-12 45kg
Trazioni 4xmax
Squat 5x5 50kg
Squat 1x12 30kg
bere acqua`;

test("righe: serie, ripetizioni, peso", () => {
  const r = riga("Squat 3x8 40kg");
  assert.deepEqual([r.chiave, r.serie, r.range, r.kg, r.certo], ["squatBil", 3, [8, 8], 40, true]);
  assert.equal(riga("Squat 3x8x40").kg, 40);
  assert.equal(riga("Squat 3x8 40").kg, 40);
  assert.equal(riga("Squat 40 kg 3x8").kg, 40);
  assert.deepEqual(riga("Rematore bilanciere 4x8/8/6/6 50 kg").range, [6, 8]);
  assert.deepEqual([riga("Curl bilanciere 3 serie da 10 25kg").serie, riga("Curl bilanciere 3 serie da 10 25kg").kg], [3, 25]);
  assert.equal(riga("Alzate laterali 4x15").chiave, "lateraliManubri");
});
test("recuperi e sforzo non diventano pesi", () => {
  for (const t of ["Squat 3x8 @8", "Squat 3x8 RPE 8", "Squat 3x8 RIR 2", "Squat 3x8 rec 90\"", "Squat 3x8 recupero 2 min", "Plank 3x30 sec"]) assert.equal(riga(t).kg, null, t);
  assert.equal(riga("Squat 3x8 40kg rec 90\"").nome, "Squat");
});
test("un nome sconosciuto resta com'è, segnato da controllare", () => {
  const r = riga("Macchina dello zio 3x10 20kg");
  assert.deepEqual([r.chiave, r.certo, r.nome], [null, false, "Macchina dello zio"]);
});
test("giorni e righe non lette", () => {
  const r = X.analizza(K, T);
  assert.deepEqual(r.giorni.map(g => [g.nome, g.esercizi.length]), [["Giorno A - Petto", 3], ["Schiena", 4]]);
  assert.deepEqual(r.saltate, ["bere acqua"]);
  assert.equal(X.analizza(K, "ciao\ncome va").giorni.length, 0);
});
test("testo e rilettura danno la stessa scheda", () => {
  const r = X.analizza(K, T), q = X.analizza(K, X.testo(K, r));
  const f = x => x.giorni.map(g => g.esercizi.map(e => [e.chiave, e.serie, e.range, e.kg]));
  assert.deepEqual(f(q), f(r));
});

const P = X.programma(K, M, { creata: "2026-12-26", giorni: X.analizza(K, T).giorni });
const ses = (data, seduta, id, kg, rip) => ({ id: data + seduta, data, sett: 1, seduta, esercizi: { [id]: { nome: "x", range: [8, 8], ripTarget: rip, serie: rip.map(r => ({ kg, rip: r, rir: 2 })) } } });
test("i carichi vengono dal testo, mai dal programma incluso", () => {
  const p = M.pianoSeduta(P, "A", "2026-12-28", [], {});
  assert.deepEqual(p.esercizi.map(e => [e.kg, e.rip.length]), [[60, 4], [18.5, 3], [40, 3]]);
  const vuoti = X.programma(K, M, { creata: "2026-12-26", giorni: X.analizza(K, "Squat 3x5\nStacco 3x5\nStacco rumeno 3x8\nPanca manubri 3x8\nAlzate laterali 3x12").giorni });
  for (const e of M.pianoSeduta(vuoti, "A", "2026-12-28", [], {}).esercizi) assert.equal(e.kg, null, e.def.nome);
});
test("la volta dopo si parte da quello che si è fatto", () => {
  const st = [ses("2026-12-28", "A", "cat.squatBil", 45, [8, 7, 7])];
  assert.equal(M.pianoSeduta(P, "A", "2026-12-30", st, {}).esercizi[2].kg, 45);
  assert.equal(M.pianoSeduta(P, "A", "2026-12-30", [ses("2026-12-28", "A", "cat.squatBil", 45, [8, 8, 8])], {}).esercizi[2].kg, 47.5);
});
test("giorni a rotazione, senza le regole del programma incluso", () => {
  assert.equal(M.prossimaSeduta(P, [], "2026-12-29").scelta, "A");
  const pr = M.prossimaSeduta(P, [ses("2026-12-28", "A", "cat.squatBil", 40, [8])], "2026-12-29");
  assert.equal(pr.scelta, "B"); assert.deepEqual(pr.avvisi, []);
  assert.equal(M.prossimaSeduta(P, [ses("2026-12-28", "B", "cat.squatBil", 40, [8])], "2026-12-29").scelta, "A");
});
test("stesso esercizio due volte nello stesso giorno: id diversi", () => {
  const ids = P.sedute.B.esercizi.map(e => e.id);
  assert.equal(new Set(ids).size, ids.length);
});
test("Drive e Andamento funzionano con la scheda propria", () => {
  const s = [Object.assign(ses("2026-12-28", "A", "cat.squatBil", 45, [8, 8]), { nomeSeduta: "Petto" })];
  const p = G.pacchetto(P, M, s, [], { cambiate: [s[0].id], togli: [] });
  assert.equal(p.testi[0].nome, "2026-12-28 A - Petto");
  assert.equal(p.dati.scheda.giorni.length, 2);
  assert.ok(A.html(A.calcola(P, M, s, [], "2026-12-29")).length > 100);
});
