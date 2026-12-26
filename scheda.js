// Scheda propria: dal testo incollato (note, messaggio del trainer) a un programma per il motore.
// Nessun modello AI: regole fisse + catalogo degli esercizi. Le funzioni sono pure (test/scheda.test.js).
// scheda = { creata, scadenza?: "YYYY-MM-DD", riscaldamento?, giorni: [{ nome, esercizi: [{ testo, nome, chiave, serie, range, kg, nota }] }] }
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
    "crunch": "crunchTerra", "curl manubri": "curlRotazione", "curl bilanciere": "curlBilanciere", "tricipiti corda": "pushCorda", "pushdown corda": "pushCorda", "french press": "frenchPressEZ",
    "lat machine avanti": "latMachine", "super rowing machine": "rematoreMacchina", "rowing machine": "rematoreMacchina", "distensioni panca piana manubri": "pancaManubri", "distensioni panca piana": "pancaBilanciere",
    "incline chest press": "chestPressInclinata", "croci su panca piana": "crociPiana", "croci panca piana": "crociPiana", "pullover": "pulloverManubrio", "rematore con manubrio panca inclinata": "rematorePetto",
    "reverse pec deck": "crociInvMacchina", "standing calf raise": "polpacciMacchina", "seated calf raise": "polpacciSeduto", "squat corpo libero": "squatLibero", "squat a corpo libero": "squatLibero",
    "push down": "pushBarra", "pushdown": "pushBarra", "abductor": "abductor", "adductor": "adductor", "knee raise": "kneeRaise", "crunch inverso": "crunchInverso", "leg curl seduto": "legCurlSeduto", "alzate frontali": "alzateFrontali", "curl": "curlRotazione"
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

  // "Curl + hammer curl 3x8+8" = due esercizi in coppia. Se non si capisce dove dividere, resta uno solo.
  function leggi(K, riga) {
    const m = riga.match(/(\d{1,2})\s*[x×*]\s*(\d{1,3})\s*\+\s*(\d{1,3})(?!\d)/i);
    if (m) {
      const nome = riga.slice(0, m.index).trim(), dopo = riga.slice(m.index + m[0].length);
      let due = nome.split(/\s*\+\s*/).filter(Boolean);
      if (due.length === 1) { // "Crunch Crunch inverso": la prima parola si ripete
        const w = nome.split(/\s+/), i = w.findIndex((x, k) => k && x.toLowerCase() === w[0].toLowerCase());
        if (i > 0) due = [w.slice(0, i).join(" "), w.slice(i).join(" ")];
      }
      if (due.length === 2) {
        const es = due.map((x, i) => leggiRiga(K, `${x} ${m[1]}x${m[2 + i]}${dopo}`));
        es.forEach((x, i) => { x.testo = riga; x.nota = [i ? `In coppia con ${due[0]}` : `In coppia: subito dopo fai ${due[1]}`, x.nota].filter(Boolean).join(" · "); });
        return es;
      }
      const e = leggiRiga(K, riga.replace(m[0], `${m[1]}x${m[2]}`));
      e.testo = riga; e.certo = false; e.nota = [`Nella scheda: ${m[0]}`, e.nota].filter(Boolean).join(" · ");
      return [e];
    }
    const e = leggiRiga(K, riga);
    return e ? [e] : null;
  }

  function leggiRiga(K, originale) {
    // "2x un minuto", "3x1 min" → secondi
    const riga = originale.replace(/([x×*])\s*(un|\d)\s*(?:minuto|minuti|min)\b\.?/i, (_, x, q) => `${x}${q.toLowerCase() === "un" ? 60 : q * 60} sec`);
    const m = riga.match(SCHEMA);
    if (!m) return null;
    let resto = riga.slice(0, m.index) + " | " + riga.slice(m.index + m[0].length);
    const note = [];
    const togli = (re, tieni) => { resto = resto.replace(re, x => { if (tieni) note.push(x.replace(/^[\s(,;·–-]+|[\s),;·]+$/g, "")); return " "; }); };
    let kg = null;
    // il peso prima di tutto il resto: "40kg", "40 kg", "@ 40"
    const mk = resto.match(/[@x×]?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:kg|kili|chili)(?![a-z])\.?/i);
    if (mk) { kg = n(mk[1]); resto = resto.replace(mk[0], " "); }
    togli(/\([^)]*\)/g, true);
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
    const LATO = /(?:\b(?:per|x)|×)\s+(?:lato|gamba|braccio|parte)\b/ig;
    const perLato = LATO.test(resto);
    resto = resto.replace(LATO, " ");
    let nome = resto.replace(/[|@]/g, " ").replace(/\s+/g, " ").replace(/^[\s:,;.–-]+|[\s:,;.–×-]+$/g, "").trim();
    const coda = nome.match(/^(.*[a-zà-ù])\s+(\d{1,3})$/i); // "Alzate frontali 71": il numero non è il nome
    if (coda) { nome = coda[1]; note.unshift("Nella scheda: " + coda[2]); }
    const r = nome ? riconosci(K, nome) : { chiave: null, certo: false, opzioni: [] };
    const e = r.chiave && K.tutti().find(x => x.chiave === r.chiave);
    let range;
    if (/^\d/.test(m[2])) { const v = m[2].split(/\D+/).filter(Boolean).map(Number); range = [Math.min(...v), Math.max(...v)]; }
    else { range = e ? e.range.slice() : [8, 12]; note.push("Serie fino a quasi cedimento"); }
    return { testo: originale, nome, chiave: r.chiave, certo: r.certo, opzioni: r.opzioni, serie: Math.min(10, Math.max(1, +m[1])), range, kg, perLato: perLato || undefined, nota: note.filter(Boolean).join(" · ") };
  }

  // Tutte le righe non capite finiscono in "saltate": l'app le mostra, niente sparisce in silenzio.
  function analizza(K, testo) {
    const giorni = [], saltate = [], riscaldamento = [];
    let scadenza, caldo = false;
    let g = null, attesa = null, vuota = true;
    const nuovo = nome => { caldo = false; g = { nome, esercizi: [] }; giorni.push(g); };
    const scarica = () => { if (attesa) { saltate.push(attesa.testo); attesa = null; } };
    for (const grezza of String(testo || "").split(/\r?\n/)) {
      const riga = grezza.replace(/^\s*(?:[-•*–·▪]+|\d{1,2}\s*[.)](?!\d))\s*/, "").replace(/[*_#]{2,}/g, "").trim();
      if (!riga) { vuota = true; continue; }
      const sc = /^scadenza\b/i.test(riga) && leggiData(riga);
      if (sc) { scadenza = sc; continue; }
      const rc = riga.match(/^riscaldamento\s*:?\s*(.*)$/i);
      if (rc) { scarica(); caldo = true; vuota = false; if (rc[1]) riscaldamento.push(rc[1]); continue; }
      const es = leggi(K, riga);
      if (caldo && vuota && riscaldamento.length) caldo = false;
      if (caldo && !GIORNO.test(riga) && !/:$/.test(riga)) { riscaldamento.push(riga); continue; }
      if (!es) {
        const titolo = riga.replace(/[:\s]+$/, "");
        if (GIORNO.test(riga) || /^[A-G]$/i.test(titolo) || /:$/.test(riga)) { scarica(); nuovo(titolo); }
        else {
          // due righe senza serie di fila: la prima, dopo una riga vuota, è il titolo del giorno
          if (attesa && attesa.vuota) { nuovo(attesa.testo); attesa = null; } else scarica();
          attesa = { testo: riga, vuota: vuota || !g };
        }
      } else {
        if (!es[0].nome && attesa) { // nome su una riga, serie su quella dopo
          const unite = leggi(K, attesa.testo + " " + riga);
          attesa = null;
          if (!g) nuovo("");
          g.esercizi.push(...unite);
        } else if (!es[0].nome) { scarica(); saltate.push(riga); }
        else {
          if (attesa && attesa.vuota) { nuovo(attesa.testo); attesa = null; } else scarica();
          if (!g) nuovo("");
          g.esercizi.push(...es);
        }
      }
      vuota = false;
    }
    scarica();
    const pieni = giorni.filter(x => x.esercizi.length);
    for (const x of giorni) if (!x.esercizi.length && x.nome) saltate.push(x.nome);
    if (pieni.length > LETTERE.length) for (const x of pieni.splice(LETTERE.length)) saltate.push(x.nome || "giorno in più", ...x.esercizi.map(e => e.testo));
    return { giorni: pieni, saltate, riscaldamento: riscaldamento.join(" · ") || undefined, scadenza };
  }

  const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
  function leggiData(t) {
    const a = t.match(new RegExp("(\\d{1,2})\\s+(" + MESI.join("|") + ")\\s+(\\d{4})", "i")), b = t.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
    const [g, m, y] = a ? [a[1], MESI.indexOf(a[2].toLowerCase()) + 1, a[3]] : b ? [b[1], b[2], b[3]] : [];
    return y && m >= 1 && m <= 12 ? `${y}-${String(m).padStart(2, "0")}-${String(g).padStart(2, "0")}` : undefined;
  }
  const dataLunga = d => `${+d.slice(8)} ${MESI[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;

  // Il testo canonico, per riaprire e modificare una scheda salvata
  function testo(K, scheda) {
    const testa = [scheda.scadenza ? "Scadenza: " + dataLunga(scheda.scadenza) : "", scheda.riscaldamento ? "Riscaldamento: " + scheda.riscaldamento : ""].filter(Boolean).map(x => x + "\n\n").join("");
    return testa + scheda.giorni.map((g, i) => {
      const t = g.nome || "Giorno " + LETTERE[i];
      return t + ":\n" + g.esercizi.map(e => `${e.nome} ${e.serie}x${e.range[0] === e.range[1] ? e.range[0] : e.range.join("-")}${e.perLato ? " per lato" : ""}${e.kg != null ? " " + String(e.kg).replace(".", ",") + "kg" : ""}${e.nota ? ` (${e.nota.replace(/[()]/g, "")})` : ""}`).join("\n");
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
        riscaldamento: scheda.riscaldamento || "5-8 minuti leggeri, poi 2-3 serie di avvicinamento con meno peso prima del primo esercizio pesante.",
        esercizi: g.esercizi.map((x, j) => {
          const e = x.chiave && K.tutti().find(c => c.chiave === x.chiave);
          let id = e ? e.id : "alt.libero." + (K.norm(x.nome).replace(/ /g, "_").slice(0, 30) || "esercizio");
          const base = id;
          for (let k = 2; usati.has(id); k++) id = base + "_" + k; // due volte nello stesso giorno: due storie
          usati.add(id);
          const corpo = !!e && e.tipo !== "k" && x.kg == null;
          return {
            id, n: String(j + 1), nome: maiuscola(x.nome || (e && e.nome)), tipo: corpo ? "corpo" : "accessorio",
            serie: x.serie, range: x.range.slice(), kg: x.kg == null ? null : x.kg, inc: (e && e.inc) || 2.5,
            perLato: !!x.perLato || !!(e && e.perLato), macchina: !!e && /macchin|cav[io]|machine|press alla|leg (press|curl|extension)|pulley|deck/i.test(e.nome), nota: x.nota || ""
          };
        })
      };
    });
    return { versione: "scheda " + scheda.creata, libera: true, scheda, base: {}, obiettivi: [], settimane, sedute };
  }

  const maiuscola = s => { s = String(s || "Esercizio"); return s[0].toUpperCase() + s.slice(1); };

  // ---------- PDF ----------
  // pagine: per ognuna gli oggetti di testo { s, x, y, w, h } con y che cresce verso il basso.
  // Se c'è una tabella con le colonne Esercizio e Serie si leggono le celle; se no, riga per riga.
  function daPdf(pagine) {
    const out = [];
    const tutto = pagine.map(p => p.map(i => i.s).join(" ")).join(" ");
    if (/scadenza/i.test(tutto)) { const d = tutto.match(new RegExp("\\d{1,2}\\s+(?:" + MESI.join("|") + ")\\s+\\d{4}", "i")); if (d) out.push("Scadenza: " + d[0], ""); }
    const righe = its => { // oggetti sulla stessa riga, da sinistra a destra
      const r = [];
      for (const i of its.slice().sort((a, b) => a.y - b.y || a.x - b.x)) { const u = r[r.length - 1]; if (u && Math.abs(u.y - i.y) < 3) u.its.push(i); else r.push({ y: i.y, its: [i] }); }
      return r.map(x => ({ y: x.y, h: Math.max(...x.its.map(i => i.h)), s: x.its.sort((a, b) => a.x - b.x).map(i => i.s).join(" ").replace(/\s+/g, " ").trim() }));
    };
    let tabelle = 0;
    const generico = [];
    for (const pag of pagine) {
      const its = pag.filter(i => i.s.trim());
      generico.push(...righe(its).map(r => r.s), "");
      const teste = its.filter(i => /^esercizi[oi]?$/i.test(i.s.trim())).map(e => ({ e, serie: its.find(s => /^serie$/i.test(s.s.trim()) && Math.abs(s.y - e.y) < 4 && s.x > e.x) })).filter(t => t.serie).sort((a, b) => a.e.y - b.e.y);
      teste.forEach((t, k) => {
        tabelle++;
        const alto = k ? teste[k - 1].e.y : -1, basso = k + 1 < teste.length ? teste[k + 1].e.y : Infinity;
        const col = ["serie", "recupero", "peso", "note"].map(n => { const i = its.find(s => s.s.trim().toLowerCase() === n && Math.abs(s.y - t.e.y) < 4); return i && { n, c: i.x + i.w / 2 }; }).filter(Boolean);
        const titolo = righe(its.filter(i => i.y > alto && i.y < t.e.y - 4)).filter(r => r.h > t.e.h * 1.3).pop();
        if (titolo) out.push("", titolo.s + ":");
        const sotto = its.filter(i => i.y > t.e.y + 4 && i.y < basso && i.h <= t.e.h * 1.3);
        const inizi = sotto.filter(i => i.x + i.w < t.e.x && /^\d{1,2}$/.test(i.s.trim())).sort((a, b) => a.y - b.y);
        inizi.forEach((r, j) => {
          const cella = sotto.filter(i => i !== r && i.y > r.y - 4 && i.y < (inizi[j + 1] ? inizi[j + 1].y - 4 : r.y + t.e.h * 6)).sort((a, b) => a.y - b.y || a.x - b.x);
          const c = { nome: [], serie: [], recupero: [], peso: [], note: [] };
          const primo = cella.find(i => Math.abs(i.x - t.e.x) < 6);
          for (const i of cella) {
            if (primo && Math.abs(i.x - t.e.x) < 6) { if (i.h >= primo.h * 0.95) c.nome.push(i.s.trim()); } // più piccolo = gruppo muscolare
            else if (i.x > t.e.x) { const m = i.x + i.w / 2; c[col.reduce((a, b) => (Math.abs(b.c - m) < Math.abs(a.c - m) ? b : a)).n].push(i.s.trim()); }
          }
          // una parola sola con "(" aperta è stata spezzata a metà: "3x6(cari" + "co" + "leggero)"
          let serie = "";
          c.serie.forEach((s, q) => { serie += (q && !(q === 1 && /^\S*\([^)\s]*$/.test(serie)) ? " " : "") + s; });
          const rec = c.recupero.join(" "), peso = c.peso.join(" ").match(/\d+(?:[.,]\d+)?/);
          const riga = [c.nome.join(" "), serie, peso ? peso[0] + "kg" : "", /^\d+$/.test(rec) ? `rec ${rec} ${+rec <= 5 ? "min" : "sec"}` : /\d/.test(rec) ? "rec " + rec : "", c.note.length ? `(${c.note.join(" ").replace(/[()]/g, "")})` : ""].filter(Boolean).join(" ");
          if (c.nome.length) out.push(riga);
        });
      });
    }
    return (tabelle ? out : generico).join("\n").trim();
  }

  // ---------- link ----------
  // La scheda viaggia dentro il link (dopo #, quindi non arriva al server), compressa.
  const via = async (b, S) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(S)).arrayBuffer());
  async function inLink(scheda) {
    const d = [1, scheda.scadenza || 0, scheda.riscaldamento || 0, scheda.giorni.map(g => [g.nome, g.esercizi.map(e => [e.nome, e.chiave || 0, e.serie, e.range[0], e.range[1], e.kg == null ? "" : e.kg, e.perLato ? 1 : 0, e.nota || 0])])];
    const b = await via(new TextEncoder().encode(JSON.stringify(d)), new CompressionStream("deflate-raw"));
    return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  // Un link può arrivare da chiunque: si tengono solo i campi attesi, con limiti.
  async function daLink(K, testo) {
    const m = String(testo).match(/#s=([\w-]{10,8000})/);
    if (!m) return null;
    try {
      const b = Uint8Array.from(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
      const d = JSON.parse(new TextDecoder().decode(await via(b, new DecompressionStream("deflate-raw"))));
      const s = (x, l) => (typeof x === "string" ? x.slice(0, l) : ""), i = (x, lo, hi) => Math.min(hi, Math.max(lo, Math.round(+x) || lo));
      const giorni = d[3].slice(0, LETTERE.length).map(g => ({ nome: s(g[0], 60), esercizi: g[1].slice(0, 30).map(e => {
        const c = K.tutti().find(x => x.chiave === e[1]), nome = s(e[0], 80) || (c ? c.nome : "Esercizio"), r = i(e[3], 1, 600);
        return { testo: nome, nome, chiave: c ? c.chiave : null, certo: true, opzioni: [...new Set([...(c ? [c.chiave] : []), ...riconosci(K, nome).opzioni])], serie: i(e[2], 1, 10), range: [r, Math.max(r, i(e[4], 1, 600))], kg: typeof e[5] === "number" && e[5] >= 0 && e[5] < 1000 ? e[5] : null, perLato: e[6] ? true : undefined, nota: s(e[7], 200) };
      }) })).filter(g => g.esercizi.length);
      return giorni.length ? { giorni, saltate: [], riscaldamento: s(d[2], 200) || undefined, scadenza: /^\d{4}-\d\d-\d\d$/.test(d[1]) ? d[1] : undefined } : null;
    } catch (_) { return null; }
  }

  // ---------- editor ----------
  const dalCatalogo = e => ({ testo: e.nome, nome: e.nome, chiave: e.chiave, certo: true, opzioni: [e.chiave], serie: 3, range: e.tipo === "k" && e.range[0] >= 6 ? [Math.max(e.range[0], 8), Math.max(e.range[0], 8) + 2] : e.range.slice(), kg: null, perLato: e.perLato || undefined, nota: "" });
  // una scheda salvata torna modificabile (l'originale non si tocca)
  function perEditor(K, s) {
    return { scadenza: s.scadenza, riscaldamento: s.riscaldamento, saltate: [], giorni: s.giorni.map(g => ({ nome: g.nome, esercizi: g.esercizi.map(x => Object.assign({}, x, { range: x.range.slice(), testo: x.nome, certo: true, opzioni: [...new Set([...(x.chiave ? [x.chiave] : []), ...riconosci(K, x.nome).opzioni])] })) })) };
  }
  // cosa è cambiato, calcolato qui e non raccontato dall'AI
  function differenze(a, b) {
    const voci = s => s.giorni.flatMap((g, i) => g.esercizi.map(e => `${LETTERE[i]}: ${e.nome} ${e.serie}x${e.range[0] === e.range[1] ? e.range[0] : e.range.join("-")}${e.kg != null ? " " + e.kg + "kg" : ""}`));
    const meno = voci(b), tolti = voci(a).filter(x => { const i = meno.indexOf(x); if (i >= 0) meno.splice(i, 1); return i < 0; });
    return { tolti, aggiunti: meno };
  }
  const istruzioniAI = K => `Modifichi schede di palestra. Ricevi una scheda e una richiesta. Rispondi SOLO con la scheda completa aggiornata, senza commenti né markdown, nello stesso formato:
- una riga "Giorno N:" per ogni giorno, massimo 7, una riga vuota tra i giorni;
- una riga per esercizio: nome, serie x ripetizioni, peso facoltativo in kg, nota facoltativa tra parentesi. Esempio: Leg press 3x8-10 60kg (rec 1 min)
- lascia identiche le righe "Scadenza:" e "Riscaldamento:" e tutto ciò che la richiesta non riguarda;
- non inventare pesi: se non sono nella scheda o nella richiesta, non scriverli.
Per gli esercizi nuovi usa se possibile questi nomi: ${K.tutti().map(e => e.nome).join("; ")}.`;
  // La risposta passa dallo stesso lettore del testo incollato. null = non è una scheda.
  function daAI(K, risposta, prima) {
    const r = analizza(K, String(risposta || "").replace(/^\s*```.*$/gm, ""));
    if (!r.giorni.length) return null;
    // gli abbinamenti corretti a mano restano
    const noti = new Map(prima.giorni.flatMap(g => g.esercizi.map(e => [K.norm(e.nome), e])));
    for (const g of r.giorni) for (const e of g.esercizi) { const v = noti.get(K.norm(e.nome)); if (v) { e.chiave = v.chiave; e.certo = v.certo; e.opzioni = v.opzioni; } }
    return r;
  }

  const Scheda = { dalCatalogo, perEditor, differenze, istruzioniAI, daAI, leggi, leggiData, dataLunga, daPdf, inLink, daLink, analizza, leggiRiga, riconosci, testo, programma, LETTERE };
  if (typeof module !== "undefined" && module.exports) module.exports = Scheda;
  else root.Scheda = Scheda;
})(typeof globalThis !== "undefined" ? globalThis : this);
