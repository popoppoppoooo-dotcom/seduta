// Scheda propria: dal testo incollato (note, messaggio del trainer) a un programma per il motore.
// Nessun modello AI: regole fisse + catalogo degli esercizi. Le funzioni sono pure (test/scheda.test.js).
// scheda = { creata: "YYYY-MM-DD", giorni: [{ nome, esercizi: [{ testo, nome, chiave, serie, range, kg, nota }] }] }
// chiave = riga del catalogo; null = esercizio libero, con il nome scritto dall'utente.
(function (root) {
  "use strict";
  const LETTERE = "ABCDEFG";
  const n = x => Number(String(x).replace(",", "."));

  // "3x10", "3 x 8-10", "4×8/8/6/6", "3 serie da 12", "3xmax"
  const SCHEMA = /(\d{1,2})\s*(?:[x×*]|(?:serie|set|sets)\s*(?:da|di|x|×|per)?)\s*(max|amrap|cedimento|\d{1,3}(?:\s*[-–\/]\s*\d{1,3})*)(?!\d)/i;
  const GIORNO = /^(?:giorno|day|seduta|allenamento|workout|sessione|luned|marted|mercoled|gioved|venerd|sabato|domenica|push|pull|legs|upper|lower|full\s*body)/i;

  // nomi generici: senza altre parole vogliono dire l'esercizio più comune
  const COMUNI = {
    "squat": "squatBil", "back squat": "squatBil", "squat bilanciere": "squatBil",
    "panca": "pancaBilanciere", "panca piana": "pancaBilanciere", "bench press": "pancaBilanciere", "panca bilanciere": "pancaBilanciere", "panca piana bilanciere": "pancaBilanciere",
    "panca manubri": "pancaManubri", "panca piana manubri": "pancaManubri",
    "panca inclinata": "inclinataBilanciere", "panca inclinata bilanciere": "inclinataBilanciere", "panca inclinata manubri": "inclinata30",
    "stacco": "staccoTerra", "stacchi": "staccoTerra", "stacco da terra": "staccoTerra", "deadlift": "staccoTerra",
    "stacco rumeno": "rdl", "stacchi rumeni": "rdl", "rdl": "rdl",
    "trazioni": "trazioni", "pull up": "trazioni", "pull ups": "trazioni",
    "lat": "latMachine", "lat machine": "latMachine", "lat pulldown": "latMachine",
    "pulley": "pulleyBasso", "leg press": "legPress", "pressa": "legPress", "leg extension": "legExtension", "hip thrust": "hipThrust",
    "leg curl": "legCurlSdraiato", "polpacci": "polpacciMacchina", "calf": "polpacciMacchina", "plank": "plank",
    "piegamenti": "piegamenti", "push up": "piegamenti", "flessioni": "piegamenti", "dip": "dipParallele", "dips": "dipParallele",
    "croci ai cavi": "crociCaviAlto", "croci cavi": "crociCaviAlto", "affondi": "affondiCamminati", "alzate laterali": "lateraliManubri", "alzate laterali manubri": "lateraliManubri",
    "lento avanti manubri": "military", "military press manubri": "military", "shoulder press manubri": "military", "hammer curl": "curlMartello", "chest press": "chestPress",
    "crunch": "crunchTerra", "curl manubri": "curlRotazione", "curl bilanciere": "curlBilanciere", "tricipiti corda": "pushCorda", "pushdown corda": "pushCorda", "french press": "frenchPressEZ"
  };

  // Restituisce { chiave, certo, opzioni: [chiavi] }. certo = false → l'app chiede di controllare.
  function riconosci(K, nome) {
    const pulito = K.norm(nome);
    const c = K.cerca(nome);
    const q = K.parole(nome);
    // a parità di parole trovate, prima il nome con meno parole in più
    const extra = e => K.parole(e.nome).filter(t => !q.includes(t)).length;
    const ord = q.length ? c.risultati.slice().sort((a, b) => (c.parziale ? 0 : extra(a) - extra(b))) : [];
    let opzioni = ord.slice(0, 8).map(e => e.chiave);
    const com = COMUNI[pulito];
    if (com && K.tutti().some(e => e.chiave === com)) return { chiave: com, certo: true, opzioni: [com, ...opzioni.filter(k => k !== com)] };
    if (!opzioni.length) return { chiave: null, certo: false, opzioni };
    // solo un nome che coincide per intero è certo; con parole mancanti meglio tenere il nome scritto
    if (c.parziale) return { chiave: null, certo: false, opzioni };
    return { chiave: opzioni[0], certo: extra(ord[0]) === 0, opzioni };
  }

  function leggiRiga(K, riga) {
    const m = riga.match(SCHEMA);
    if (!m) return null;
    let resto = riga.slice(0, m.index) + " | " + riga.slice(m.index + m[0].length);
    const note = [];
    const togli = (re, tieni) => { resto = resto.replace(re, x => { if (tieni) note.push(x.replace(/^[\s(,;–-]+|[\s),;]+$/g, "")); return " "; }); };
    let kg = null;
    // il peso prima di tutto il resto: "40kg", "40 kg", "@ 40"
    const mk = resto.match(/[@x×]?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:kg|kili|chili)(?![a-z])\.?/i);
    if (mk) { kg = n(mk[1]); resto = resto.replace(mk[0], " "); }
    togli(/\b(?:rir|rpe)\s*@?\s*\d+(?:[.,]\d)?(?:\s*-\s*\d+)?/ig, true);
    togli(/\b(?:rec(?:upero)?|riposo|rest|pausa)\b\.?:?\s*\d+(?:[.,:]\d+)?(?:\s*-\s*\d+)?\s*(?:secondi|sec|s|minuti|min|m|['’"”″′]+)?\s*(?:\d+\s*["”″])?/ig, true);
    const secondi = /^\s*\|?\s*(?:secondi|sec|s|["”″])(?![a-z])/i.test(resto.slice(resto.indexOf("|") + 1));
    if (secondi) { resto = resto.replace(/\|\s*(?:secondi|sec|s|["”″])(?![a-z])/i, "| "); note.push("Le ripetizioni sono secondi"); }
    togli(/\d+(?:[.,]\d+)?\s*(?:secondi|sec|minuti|min|['’"”″′]+)(?![a-z])/ig, true);
    resto = resto.replace(/\|\s*(?:rip(?:etizioni)?|reps?|colpi)\b\.?/i, "| ");
    if (kg == null) {
      const mb = resto.match(/\|\s*[@x×,;:–-]*\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*$/);
      if (mb && !(/@/.test(mb[0]) && n(mb[1]) <= 10)) kg = n(mb[1]); // "@8" da solo è uno sforzo (RPE), non un peso
      if (mb) resto = resto.replace(mb[0], " ");
    }
    togli(/\([^)]*\)/g, true);
    const perLato = /\bper\s+(?:lato|gamba|braccio|parte)\b/i.test(resto);
    resto = resto.replace(/\bper\s+(?:lato|gamba|braccio|parte)\b/ig, " ");
    const nome = resto.replace(/[|@]/g, " ").replace(/\s+/g, " ").replace(/^[\s:,;.–-]+|[\s:,;.–×-]+$/g, "").trim();
    const r = nome ? riconosci(K, nome) : { chiave: null, certo: false, opzioni: [] };
    const e = r.chiave && K.tutti().find(x => x.chiave === r.chiave);
    let range;
    if (/^\d/.test(m[2])) { const v = m[2].split(/\D+/).filter(Boolean).map(Number); range = [Math.min(...v), Math.max(...v)]; }
    else { range = e ? e.range.slice() : [8, 12]; note.push("Serie fino a quasi cedimento"); }
    return { testo: riga, nome, chiave: r.chiave, certo: r.certo, opzioni: r.opzioni, serie: Math.min(10, Math.max(1, +m[1])), range, kg, perLato: perLato || undefined, nota: note.filter(Boolean).join(" · ") };
  }

  // Tutte le righe non capite finiscono in "saltate": l'app le mostra, niente sparisce in silenzio.
  function analizza(K, testo) {
    const giorni = [], saltate = [];
    let g = null, attesa = null, vuota = true;
    const nuovo = nome => { g = { nome, esercizi: [] }; giorni.push(g); };
    const scarica = () => { if (attesa) { saltate.push(attesa.testo); attesa = null; } };
    for (const grezza of String(testo || "").split(/\r?\n/)) {
      const riga = grezza.replace(/^\s*(?:[-•*–·▪]+|\d{1,2}\s*[.)](?!\d))\s*/, "").replace(/[*_#]{2,}/g, "").trim();
      if (!riga) { vuota = true; continue; }
      const es = leggiRiga(K, riga);
      if (!es) {
        const titolo = riga.replace(/[:\s]+$/, "");
        if (GIORNO.test(riga) || /^[A-G]$/i.test(titolo) || /:$/.test(riga)) { scarica(); nuovo(titolo); }
        else {
          // due righe senza serie di fila: la prima, dopo una riga vuota, è il titolo del giorno
          if (attesa && attesa.vuota) { nuovo(attesa.testo); attesa = null; } else scarica();
          attesa = { testo: riga, vuota: vuota || !g };
        }
      } else {
        if (!es.nome && attesa) { // nome su una riga, serie su quella dopo
          const unita = leggiRiga(K, attesa.testo + " " + riga);
          attesa = null;
          if (!g) nuovo("");
          g.esercizi.push(unita);
        } else if (!es.nome) { scarica(); saltate.push(riga); }
        else {
          if (attesa && attesa.vuota) { nuovo(attesa.testo); attesa = null; } else scarica();
          if (!g) nuovo("");
          g.esercizi.push(es);
        }
      }
      vuota = false;
    }
    scarica();
    const pieni = giorni.filter(x => x.esercizi.length);
    for (const x of giorni) if (!x.esercizi.length && x.nome) saltate.push(x.nome);
    if (pieni.length > LETTERE.length) for (const x of pieni.splice(LETTERE.length)) saltate.push(x.nome || "giorno in più", ...x.esercizi.map(e => e.testo));
    return { giorni: pieni, saltate };
  }

  // Il testo canonico, per riaprire e modificare una scheda salvata
  function testo(K, scheda) {
    return scheda.giorni.map((g, i) => {
      const t = g.nome || "Giorno " + LETTERE[i];
      return t + ":\n" + g.esercizi.map(e => `${e.nome} ${e.serie}x${e.range[0] === e.range[1] ? e.range[0] : e.range.join("-")}${e.perLato ? " per lato" : ""}${e.kg != null ? " " + String(e.kg).replace(".", ",") + "kg" : ""}`).join("\n");
    }).join("\n\n");
  }

  // Dalla scheda all'oggetto che il motore già usa (stessa forma di programma.js).
  // Settimane tutte uguali per 10 anni: niente cicli, scarichi o date altrui.
  function programma(K, M, scheda) {
    const inizio = M.lunediDi(scheda.creata), settimane = [];
    const t0 = Date.parse(inizio + "T12:00:00Z");
    for (let i = 0; i < 520; i++) settimane.push({ n: i + 1, inizio: new Date(t0 + i * 7 * 864e5).toISOString().slice(0, 10), blocco: "La tua scheda", acc: [8, 12], rir: [1, 3], traz: [3, null], salti: null });
    const sedute = {};
    scheda.giorni.slice(0, LETTERE.length).forEach((g, i) => {
      const l = LETTERE[i], usati = new Set();
      sedute[l] = {
        nome: g.nome || "Giorno " + l,
        riscaldamento: "5-8 minuti leggeri, poi 2-3 serie di avvicinamento con meno peso prima del primo esercizio pesante.",
        esercizi: g.esercizi.map((x, j) => {
          const e = x.chiave && K.tutti().find(c => c.chiave === x.chiave);
          let id = e ? e.id : "alt.libero." + (K.norm(x.nome).replace(/ /g, "_").slice(0, 30) || "esercizio");
          const base = id;
          for (let k = 2; usati.has(id); k++) id = base + "_" + k; // due volte nello stesso giorno: due storie
          usati.add(id);
          const corpo = !!e && e.tipo !== "k" && x.kg == null;
          return {
            id, n: String(j + 1), nome: e ? e.nome : x.nome, tipo: corpo ? "corpo" : "accessorio",
            serie: x.serie, range: x.range.slice(), kg: x.kg == null ? null : x.kg, inc: (e && e.inc) || 2.5,
            perLato: !!x.perLato || !!(e && e.perLato), macchina: !!e && /macchin|cav[io]|machine|press alla|leg (press|curl|extension)|pulley|deck/i.test(e.nome), nota: x.nota || ""
          };
        })
      };
    });
    return { versione: "scheda " + scheda.creata, libera: true, scheda, base: {}, obiettivi: [], settimane, sedute };
  }

  const Scheda = { analizza, leggiRiga, riconosci, testo, programma, LETTERE };
  if (typeof module !== "undefined" && module.exports) module.exports = Scheda;
  else root.Scheda = Scheda;
})(typeof globalThis !== "undefined" ? globalThis : this);
