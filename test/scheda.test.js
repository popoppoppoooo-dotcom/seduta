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

test("coppie: due esercizi, nota su quale viene dopo", () => {
  const f = t => X.leggi(K, t).map(e => [e.chiave, e.serie, e.range[0]]);
  assert.deepEqual(f("Curl +hammer curl 3x8+8"), [["curlRotazione", 3, 8], ["curlMartello", 3, 8]]);
  assert.deepEqual(f("Crunch Crunch inverso 3x 10+10"), [["crunchTerra", 3, 10], ["crunchInverso", 3, 10]]);
  assert.match(X.leggi(K, "Abductor + Adductor 3x15+12")[0].nota, /subito dopo fai Adductor/);
  const uno = X.leggi(K, "Squat 3x8+8"); // non si sa dove dividere: resta uno, da controllare
  assert.deepEqual([uno.length, uno[0].certo], [1, false]);
});
test("minuti, lato, numeri in coda al nome", () => {
  assert.deepEqual([riga("Plank 2x un minuto").serie, riga("Plank 2x un minuto").range], [2, [60, 60]]);
  assert.equal(riga("Super rowing machine 3x12 x lato").perLato, true);
  assert.equal(riga("Alzate frontali 71 3x8").nome, "Alzate frontali");
  assert.equal(riga("Alzate frontali 71 3x8").kg, null);
});
// tabella come nei PDF delle palestre: colonne, gruppo muscolare più piccolo, celle spezzate
const o = (s, x, y, h = 9, w = s.length * 4) => ({ s, x, y, w, h });
const PAG = [[o("SCADENZA", 200, 10, 7), o("6 marzo 2027", 200, 20, 10), o("Giorno 1", 30, 50, 16), o("#", 34, 100), o("Esercizio", 50, 100), o("Serie", 195, 100), o("Recupero", 230, 100), o("Peso", 300, 100), o("Note", 340, 100),
  o("1", 36, 120), o("Rematore con manubrio panca", 50, 120), o("inclinata", 50, 130), o("Dorsali", 50, 140, 7), o("3x8", 199, 120), o("1", 244, 120),
  o("2", 36, 160), o("Hip thrust", 50, 160), o("Glutei", 50, 170, 7), o("3x6(cari", 189, 160), o("co", 200, 170), o("leggero)", 189, 180), o("1", 244, 160), o("20", 304, 160)]];
test("PDF con tabella", () => {
  const r = X.analizza(K, X.daPdf(PAG));
  assert.equal(r.scadenza, "2027-03-06"); assert.deepEqual(r.saltate, []);
  assert.deepEqual(r.giorni.map(g => [g.nome, g.esercizi.map(e => [e.nome, e.serie, e.range, e.kg])]), [["Giorno 1", [["Rematore con manubrio panca inclinata", 3, [8, 8], null], ["Hip thrust", 3, [6, 6], 20]]]]);
  assert.match(r.giorni[0].esercizi[1].nota, /carico leggero.*rec 1 min/);
});
test("PDF senza tabella: riga per riga", () => {
  const r = X.analizza(K, X.daPdf([[o("Squat", 30, 10), o("3x8", 80, 10), o("Panca piana 3x10", 30, 30)]]));
  assert.deepEqual(r.giorni[0].esercizi.map(e => e.chiave), ["squatBil", "pancaBilanciere"]);
});
test("link: andata e ritorno; rotti o strani non fanno danni", async () => {
  const r = X.analizza(K, "Riscaldamento: Tappeto 10 min\n\nScadenza: 6 marzo 2027\n\nGiorno 1:\nCurl + hammer curl 3x8+8 rec 1 min\nPanca piana 3x8 42,5kg");
  const q = await X.daLink(K, "https://x/#s=" + await X.inLink(r));
  const f = z => [z.riscaldamento, z.scadenza, z.giorni.map(g => [g.nome, g.esercizi.map(e => [e.nome, e.chiave, e.serie, e.range, e.kg, e.nota])])];
  assert.deepEqual(f(q), f(r));
  assert.equal(await X.daLink(K, "#s=AAAAAAAAAAAAAAAA"), null);
  assert.equal(await X.daLink(K, "ciao"), null);
  const X2 = await X.daLink(K, "#s=" + await X.inLink({ giorni: [{ nome: 5, esercizi: [{ nome: "<b>", chiave: "nope", serie: 999, range: [-3, "x"], kg: "20", nota: {} }] }] }));
  assert.deepEqual([X2.giorni[0].nome, X2.giorni[0].esercizi[0].chiave, X2.giorni[0].esercizi[0].serie, X2.giorni[0].esercizi[0].range, X2.giorni[0].esercizi[0].kg], ["", null, 10, [1, 1], null]);
});
test("AI: la risposta passa dal lettore, le differenze le calcola il codice", () => {
  const prima = X.analizza(K, "Giorno 1:\nLeg press 3x8 60kg\nSuper macchina 3x10\n\nGiorno 2:\nPlank 2x un minuto");
  prima.giorni[0].esercizi[1].chiave = "legExtension"; prima.giorni[0].esercizi[1].certo = true; // corretto a mano
  const r = X.daAI(K, "```\nGiorno 1:\nHip thrust 3x8\nSuper macchina 3x10\n\nGiorno 2:\nPlank 2x60 sec\n```", prima);
  assert.equal(r.giorni[0].esercizi[1].chiave, "legExtension");
  assert.deepEqual(X.differenze(prima, r), { tolti: ["A: Leg press 3x8 60kg"], aggiunti: ["A: Hip thrust 3x8"] });
  assert.equal(X.daAI(K, "Mi dispiace, non posso.", prima), null);
  assert.ok(X.istruzioniAI(K).includes("Leg press"));
});
test("editor: riapre una scheda senza toccarla; ogni esercizio del catalogo si può aggiungere", () => {
  const s = { creata: "2026-12-26", giorni: X.analizza(K, T).giorni }, e = X.perEditor(K, s);
  e.giorni[0].esercizi[0].range[0] = 99;
  assert.equal(s.giorni[0].esercizi[0].range[0], 8);
  const tutti = K.tutti().map(X.dalCatalogo);
  for (const x of tutti) assert.ok(x.range[0] >= 1 && x.range[1] >= x.range[0], x.nome);
  const P7 = X.programma(K, M, { creata: "2026-12-26", giorni: [{ nome: "x", esercizi: tutti }] });
  assert.equal(M.pianoSeduta(P7, "A", "2026-12-28", [], {}).esercizi.length, tutti.length);
});
