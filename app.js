// Work-out (ex Seduta): interfaccia. Dati sul telefono (IndexedDB); a ogni fine seduta
// copia automatica su Google Drive (drive.js + drive/Codice.gs), backup completo con "Condividi".
(function () {
  "use strict";
  // P: il programma attivo. Quello incluso, oppure la scheda propria incollata dall'utente (scheda.js)
  let P = globalThis.PROGRAMMA;
  const giorniP = () => Object.keys(P.sedute);
  const X = globalThis.Scheda, M = globalThis.Motore, A = globalThis.Assistente, G = globalThis.Drive, K = globalThis.Catalogo;
  const $ = s => document.querySelector(s);
  const vista = $("#vista");

  // ---------------- archivio (IndexedDB) ----------------
  const DB = (() => {
    let p;
    const apri = () => p || (p = new Promise((ok, ko) => {
      const r = indexedDB.open("seduta", 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const n of ["sedute", "corpo", "foto", "chat"]) d.createObjectStore(n, { keyPath: "id" });
        d.createObjectStore("kv", { keyPath: "k" });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    }));
    async function tx(store, modo, fn) {
      const d = await apri();
      return new Promise((ok, ko) => {
        const t = d.transaction(store, modo);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => ok(req && "result" in req ? req.result : undefined);
        t.onerror = () => ko(t.error);
        t.onabort = () => ko(t.error || new Error("transazione annullata"));
      });
    }
    return {
      tutti: s => tx(s, "readonly", st => st.getAll()),
      prendi: (s, k) => tx(s, "readonly", st => st.get(k)),
      metti: (s, v) => tx(s, "readwrite", st => st.put(v)),
      togli: (s, k) => tx(s, "readwrite", st => st.delete(k)),
      kv: async k => ((await tx("kv", "readonly", st => st.get(k))) || {}).v,
      kvMetti: (k, v) => tx("kv", "readwrite", st => st.put({ k, v }))
    };
  })();

  // ---------------- stato ----------------
  const S = {
    vista: "oggi", sedute: [], corpo: [], chat: [], imp: {}, bozza: null,
    alternative: {}, sapere: "", forma: "ok", pront: {}, riepilogo: null, allegati: [], inCorso: null, sotto: null,
    zone: [], zoneTesto: "", zoneViste: false, cerca: "" // dolori di oggi (prima di iniziare) e ricerca in Cambia
  };
  const IMP0 = { fornitore: "", modello: "gemini-3.8-flash", chiave: "", modelloOR: "deepseek/deepseek-v4.1-flash", chiaveOR: "", profilo: "", tema: "auto", ultimoBackup: null };
  // valori che restano solo su questo telefono: mai nei backup né su Drive
  const SEGRETI = ["chiave", "chiaveOR", "driveUrl", "driveToken"];
  const senzaSegreti = o => { const x = Object.assign({}, o); for (const k of SEGRETI) delete x[k]; return x; };
  // fornitore del coach: quello scelto, altrimenti quello di cui c'è la chiave (OpenRouter se ci sono entrambe)
  const fornitore = () => S.imp.fornitore || (S.imp.chiaveOR ? "openrouter" : S.imp.chiave ? "gemini" : "openrouter");
  const chiaveAttiva = () => (fornitore() === "gemini" ? S.imp.chiave : S.imp.chiaveOR);

  // ---------------- utilità ----------------
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const oggi = () => new Date().toLocaleDateString("sv");
  const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
  const GG = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
  const dataBreve = d => { const x = new Date(d + "T12:00:00"); return `${GG[x.getDay()]} ${x.getDate()} ${MESI[x.getMonth()]}`; };
  const num = v => { if (v === "" || v == null) return null; const n = Number(String(v).replace(",", ".")); return isFinite(n) ? n : null; };
  const kg = M.fmtKg;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function toast(t, ms = 2400) {
    const d = document.createElement("div"); d.className = "toast"; d.textContent = t;
    document.body.appendChild(d); setTimeout(() => d.remove(), ms);
  }
  const vibra = () => { try { navigator.vibrate && navigator.vibrate(12); } catch (_) {} };
  const urlFoto = new Map();
  async function srcFoto(id) {
    if (urlFoto.has(id)) return urlFoto.get(id);
    const f = await DB.prendi("foto", id);
    if (!f) return "";
    const u = URL.createObjectURL(f.blob); urlFoto.set(id, u); return u;
  }
  async function riempiFoto(radice) {
    for (const el of radice.querySelectorAll("[data-foto]")) {
      const u = await srcFoto(el.dataset.foto);
      if (el.tagName === "IMG") el.src = u; else el.style.backgroundImage = `url("${u}")`;
    }
  }
  async function comprimi(file, lato = 1600, q = 0.82) {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const f = Math.min(1, lato / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(ok => c.toBlob(ok, "image/jpeg", q));
  }
  function attivaProgramma() { P = S.imp.scheda ? X.programma(K, M, S.imp.scheda) : globalThis.PROGRAMMA; }
  // telefono nuovo senza scheda: benvenuto. Il programma incluso ha i carichi di un'altra persona,
  // quindi un utente nuovo non ci finisce mai (nemmeno se registra solo il peso).
  const primoAvvio = () => !S.imp.scheda && !!S.imp.nuovoUtente;
  async function salvaImp() { await DB.kvMetti("imp", S.imp); }
  // storico per i calcoli: dopo "Palestra nuova" macchine e cavi ripartono da zero (lo storico vero resta)
  const sto = () => M.perPalestra(P, S.sedute, S.imp.nuovaPalestra);
  let timerBozza;
  function salvaBozza() { clearTimeout(timerBozza); timerBozza = setTimeout(() => DB.kvMetti("bozza", S.bozza), 250); }

  // ---------------- invio a Drive ----------------
  // La coda resta salvata finché lo script non conferma: senza rete parte alla prossima occasione
  // (apertura dell'app, ritorno della rete, ritorno sull'app).
  let invioDrive = null;
  async function codaDrive() { return Object.assign({ cambiate: [], togli: [], sporco: false }, (await DB.kv("driveCoda")) || {}); }
  async function segnaDrive(o) {
    const c = await codaDrive();
    if (o.cambiata && !c.cambiate.includes(o.cambiata)) c.cambiate.push(o.cambiata);
    if (o.tolta) { c.cambiate = c.cambiate.filter(x => x !== o.tolta); if (!c.togli.includes(o.tolta)) c.togli.push(o.tolta); }
    c.sporco = true;
    await DB.kvMetti("driveCoda", c);
  }
  function sincronizzaDrive(tutto) {
    if (!S.imp.driveUrl || !S.imp.driveToken) return Promise.resolve(null);
    if (invioDrive) return invioDrive.then(() => sincronizzaDrive(tutto));
    invioDrive = (async () => {
      const c = await codaDrive();
      if (tutto) { c.cambiate = S.sedute.filter(x => !x.iniziale).map(x => x.id); c.sporco = true; }
      if (!c.sporco && !c.cambiate.length && !c.togli.length) return null;
      if (navigator.onLine === false) { S.drive = { stato: "coda", n: c.cambiate.length }; return null; }
      S.drive = { stato: "invio" }; aggiornaDrive();
      try {
        const r = await G.invia(S.imp.driveUrl, S.imp.driveToken, G.pacchetto(P, M, S.sedute, S.corpo, c));
        // tolgo dalla coda solo ciò che è partito: nel frattempo può essersi aggiunta una seduta
        const ora = await codaDrive();
        ora.cambiate = ora.cambiate.filter(x => !c.cambiate.includes(x));
        ora.togli = ora.togli.filter(x => !c.togli.includes(x));
        ora.sporco = ora.cambiate.length > 0 || ora.togli.length > 0;
        await DB.kvMetti("driveCoda", ora);
        S.drive = { stato: "ok", ts: Date.now(), n: r.scritti };
        S.imp.driveUltimo = Date.now(); if (r.foglio) S.imp.driveFoglio = r.foglio; await salvaImp();
      } catch (e) {
        S.drive = { stato: e.message === "offline" ? "coda" : "errore", errore: e.message, n: c.cambiate.length };
      }
      return S.drive;
    })().finally(() => { invioDrive = null; aggiornaDrive(); });
    return invioDrive;
  }
  const oraBreve = ts => new Date(ts).toLocaleTimeString("it", { hour: "2-digit", minute: "2-digit" });
  function testoDrive() {
    if (!S.imp.driveUrl) return `Drive non collegato: <a href="#" data-az="vai" data-v="drive">collegalo una volta</a> e ogni seduta arriva da sola nella cartella Registro.`;
    const d = S.drive || {};
    if (d.stato === "invio") return "Invio a Drive…";
    if (d.stato === "ok") return `Caricata su Drive ✓ alle ${oraBreve(d.ts)}`;
    if (d.stato === "coda") return "Senza rete: in coda, parte da sola appena c'è campo.";
    if (d.stato === "errore") return `Invio a Drive non riuscito: ${esc(d.errore)} Riprova più tardi da sola; <a href="#" data-az="vai" data-v="drive">dettagli</a>.`;
    return S.imp.driveUltimo ? `Drive aggiornato alle ${oraBreve(S.imp.driveUltimo)}.` : "";
  }
  function aggiornaDrive() { const el = document.getElementById("statoDrive"); if (el) el.innerHTML = testoDrive(); }

  // ---------------- avvio ----------------
  async function avvio() {
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) {}
    S.imp = Object.assign({}, IMP0, (await DB.kv("imp")) || {});
    // vecchi predefiniti (2.5 non è più dato agli utenti nuovi): passa a 3.8 Flash
    if (!S.imp.modello || /^gemini-(flash-latest|2\.|1\.)/.test(S.imp.modello)) { S.imp.modello = IMP0.modello; await salvaImp(); }
    S.bozza = (await DB.kv("bozza")) || null;
    S.sedute = await DB.tutti("sedute");
    S.corpo = await DB.tutti("corpo");
    S.chat = (await DB.tutti("chat")).sort((a, b) => a.ts - b.ts);
    if (S.imp.nuovoUtente == null) { S.imp.nuovoUtente = !S.sedute.length && !S.corpo.length && !S.bozza && !S.imp.scheda; await salvaImp(); }
    applicaTema();
    attivaProgramma();
    sincronizzaDrive();
    try { S.alternative = await (await fetch("alternative.json")).json(); } catch (_) { S.alternative = {}; }
    const link = /^#s=/.test(location.hash) && location.hash;
    if (link) history.replaceState(null, "", "#oggi"); else if (location.hash.slice(1)) S.vista = location.hash.slice(1);
    render();
    if (link) apriLink(link);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").then(reg => {
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          nw && nw.addEventListener("statechange", () => {
            if (nw.state === "installed" && navigator.serviceWorker.controller) toast("Nuova versione pronta: chiudi e riapri l'app.", 5000);
          });
        });
      }).catch(() => {});
      navigator.serviceWorker.ready.then(() => setTimeout(precaricaFoto, 4000)).catch(() => {});
    }
  }
  // le foto degli esercizi del programma restano in cache: in palestra si vedono anche senza campo
  function precaricaFoto() {
    if (!navigator.onLine) return;
    const foto = new Set();
    for (const l of Object.keys(P.sedute)) for (const x of P.sedute[l].esercizi) { const e = K.di(x.id); if (e && e.foto) foto.add(e.foto); }
    for (const f of foto) for (const n of [0, 1]) fetch(`img/${encodeURIComponent(f)}-${n}.jpg`).catch(() => {});
  }
  function applicaTema() {
    const t = S.imp.tema;
    if (t === "chiaro" || t === "scuro") document.documentElement.dataset.tema = t; else delete document.documentElement.dataset.tema;
  }

  function vai(v) { S.vista = v; history.replaceState(null, "", "#" + v); render(); window.scrollTo(0, 0); }
  function render() {
    for (const b of document.querySelectorAll("#nav button")) b.setAttribute("aria-current", String(b.dataset.vai === S.vista.split("/")[0]));
    const f = { oggi: vOggi, corpo: vCorpo, coach: vCoach, altro: vAltro, storico: vStorico, partenza: vPartenza, assistente: vImpAssistente, aiuto: vAiuto, settimana: vSettimana, scheda: vScheda, drive: vDrive, andamento: vAndamento }[S.vista.split("/")[0]] || vOggi;
    f();
  }

  // ================= ALLENAMENTO =================
  function vOggi() {
    if (S.bozza) return vSeduta();
    if (S.riepilogo) return vRiepilogo();
    if (primoAvvio()) return vBenvenuto();
    const d = oggi();
    const w = M.settimanaDi(P, d);
    const pr = M.prossimaSeduta(P, sto(), d, { forma: S.forma });
    let h = `<h1>${P.libera ? "La tua scheda" : w ? `Settimana ${w.n} · ${esc(w.blocco)}${ondaTxt(w)}` : "Fuori programma"}</h1>`;
    if (w) {
      h += `<p class="tenue">${dataBreve(d)}${P.libera ? "" : ` · RIR ${w.rir[0]}${w.rir[1] !== w.rir[0] ? "-" + w.rir[1] : ""}${w.deload ? " · scarico" : ""}`}</p>`;
      if (w.nota) h += `<div class="avviso">${esc(w.nota)}</div>`;
    } else {
      const ultimaW = P.settimane[P.settimane.length - 1];
      h += `<div class="avviso">${d < P.settimane[0].inizio ? "Il programma inizia il " + dataBreve(P.settimane[0].inizio) + "." : "Il programma è finito (copriva fino alla settimana del " + dataBreve(ultimaW.inizio) + "). Chiedi al coach un nuovo programma.js."}</div>`;
    }
    for (const a of pr.avvisi) h += `<div class="avviso">${esc(a)}</div>`;
    const giorniBackup = S.imp.ultimoBackup ? M.giorni(S.imp.ultimoBackup, d) : null;
    if (P.libera) {
      if (S.imp.daSalvare && !S.imp.driveUrl) h += `<div class="avviso">L'ultimo allenamento non è ancora su Google Drive. <a href="#" data-az="esporta">Salvalo ora</a></div>`;
      const g = P.scheda.scadenza ? M.giorni(d, P.scheda.scadenza) : null;
      if (g != null && g <= 7) h += `<div class="avviso">La scheda ${g < 0 ? "è scaduta" : g === 0 ? "scade oggi" : "scade"} il ${X.dataLunga(P.scheda.scadenza)}. <a href="#" data-az="vai" data-v="scheda">Carica la nuova</a></div>`.replace("scade oggi il", "scade oggi,");
      h += cartaInstalla();
    } else if (S.sedute.length && (giorniBackup == null || giorniBackup > 7)) h += `<div class="avviso errore">Backup su Drive ${giorniBackup == null ? "mai fatto" : "di " + giorniBackup + " giorni fa"}. <a href="#" data-az="esporta">Fallo ora</a></div>`;
    if (w) {
      const domande = [["sonno", "Sonno stanotte", ["7 h +", "6-7 h", "5-6 h", "< 5 h"]], ["dolori", "Indolenzimento (muscoli di oggi)", ["nessuno", "leggero", "evidente", "forte"]], ["energia", "Energia", ["buona", "normale", "bassa", "a terra"]]];
      const esito = { ok: "Verde: seduta normale.", giu: "Giallo, giornata no: una serie in meno per esercizio e un RIR in più. I carichi non cambiano.", rosso: "Rosso: giornata no e niente salti." + (P.libera ? "" : " Se la seduta è A o C, meglio B o D oggi.") }[S.forma];
      h += `<div class="card"><span class="etich">Come stai oggi? (3 tocchi, facoltativo)</span>
        ${domande.map(([k, t, opz]) => `<div class="tenue3" style="margin-top:8px">${t}</div><div class="rir pront">${opz.map((o, i) => `<button class="${S.pront[k] === i ? "si" : ""}" data-az="pront" data-k="${k}" data-v="${i}">${o}</button>`).join("")}</div>`).join("")}
        <p class="${S.forma === "ok" ? "tenue3" : "avviso"}" style="margin-top:8px">${esito}${S.forma === "rosso" ? " Con febbre o malattia: niente seduta." : ""}</p></div>`;
      h += cartaDolori(d, pr);
      h += `<span class="etich">Seduta</span><div class="sedute" style="margin-top:6px">${giorniP().map(l =>
        `<button data-az="inizia" data-l="${l}" class="${pr.fatte.includes(l) ? "fatta" : ""} ${pr.scelta === l ? "consigliata" : ""}">${l}<small>${pr.fatte.includes(l) ? "fatta" : esc(P.libera ? P.sedute[l].nome.slice(0, 14) : P.sedute[l].nome.split(" ")[0])}</small></button>`).join("")}</div>`;
      if (pr.scelta) h += `<button class="btn prim largo" style="margin-top:12px;min-height:56px;font-size:18px" data-az="inizia" data-l="${pr.scelta}">Inizia ${pr.scelta} · ${esc(P.sedute[pr.scelta].nome)}</button>`;
      else h += `<p class="tenue" style="margin-top:12px">Settimana completa. Recupera.</p>`;
      h += `<p style="margin-top:14px"><a href="#" data-az="vai" data-v="settimana">${P.libera ? "Vedi tutta la scheda" : "Vedi il piano della settimana"}</a></p>`;
    }
    const ult = [...S.sedute].filter(s => !s.iniziale).sort((a, b) => (a.data < b.data ? 1 : -1))[0];
    if (ult) h += `<h2>Ultima seduta</h2><pre class="testo">${esc(M.testoSeduta(P, ult))}</pre>`;
    else if (!S.sedute.length && !P.libera) h += `<div class="card"><b>Primo avvio.</b> Inserisci i carichi da cui partire in <a href="#" data-az="vai" data-v="partenza">Altro → Carichi di partenza</a>, oppure importa il file preparato sul Mac in <a href="#" data-az="vai" data-v="altro">Altro → Importa</a>. Puoi anche iniziare subito: dove manca il carico l'app te lo chiede.</div>`;
    vista.innerHTML = h;
  }

  // ---- dolori di oggi: zone da non caricare, chieste a ogni seduta ----
  const doloriOggi = () => [...new Set([...S.zone, ...K.doloriDaTesto(S.zoneTesto)])];
  const doloriBozza = b => [...new Set([...(b.dolori || []), ...K.doloriDaTesto(b.doloriTesto || "")])];
  const elencoDolori = ds => ds.map(K.nomeDolore).join(", ");
  function sceltaZone(sel, testo, az, campo) {
    return `<div class="rir pront" style="flex-wrap:wrap">${Object.keys(K.ZONE).map(k => `<button class="${sel.includes(k) ? "si" : ""}" data-az="${az}" data-k="${k}">${esc(K.ZONE[k][0])}</button>`).join("")}</div>
      <input data-campo="${campo}" value="${esc(testo)}" placeholder="Altro: scrivi dove (es. gomito destro, bicipite)" style="margin-top:8px">`;
  }
  function cartaDolori(d, pr) {
    const ds = doloriOggi();
    let h = `<div class="card"><span class="etich">Dolori o fastidi oggi?</span>${sceltaZone(S.zone, S.zoneTesto, "zona", "zoneTesto")}`;
    const ult = [...S.sedute].filter(s => !s.iniziale && s.dolori && s.dolori.length && M.giorni(s.data, d) <= 10).sort((a, b) => (a.data < b.data ? 1 : -1))[0];
    if (!ds.length && ult && !S.zoneViste) h += `<p class="tenue3" style="margin-top:8px">L'ultima volta (${dataBreve(ult.data)}): ${esc(elencoDolori(ult.dolori))}. Ancora? <a href="#" data-az="zoneUltime">Sì</a> · <a href="#" data-az="zoneNo">No, passato</a></p>`;
    if (ds.length) {
      const imp = {};
      for (const l of giorniP()) imp[l] = K.impatto(M.pianoSeduta(P, l, d, sto(), { forma: S.forma }), ds);
      const sc = pr.scelta, rimaste = giorniP().filter(l => !pr.fatte.includes(l) && l !== sc);
      const meglio = rimaste.filter(l => imp[l].quota <= 0.15).sort((a, b) => imp[a].quota - imp[b].quota)[0];
      h += `<p class="tenue3" style="margin-top:8px">Serie che caricano ${esc(elencoDolori(ds))}: ${giorniP().map(l => `${l} ${Math.round(imp[l].quota * 100)}%`).join(" · ")}</p>`;
      if (sc && imp[sc].quota > 0.25 && meglio) h += `<div class="avviso" style="margin-top:6px">${sc} carica molto la zona (${esc(imp[sc].nomi.slice(0, 3).join(", ").toLowerCase())}). Oggi meglio ${meglio}, e ${sc} più avanti in settimana.
        <button class="btn piccolo prim" style="margin-top:6px" data-az="inizia" data-l="${meglio}">Inizia ${meglio} · ${esc(P.sedute[meglio].nome)}</button></div>`;
      h += `<p class="tenue3" style="margin-top:6px">All'inizio della seduta ti propongo cosa sostituire o saltare, solo per oggi.</p>`;
    }
    return h + `</div>`;
  }

  function vSettimana() {
    const d = oggi(), w = M.settimanaDi(P, d);
    let h = `<p><a href="#" data-az="vai" data-v="oggi">← Allenamento</a></p><h1>${P.libera ? "La tua scheda" : "Piano della settimana"}</h1>`;
    if (!w) { vista.innerHTML = h + "<p>Fuori programma.</p>"; return; }
    if (P.libera) h += `<p><a href="#" data-az="vai" data-v="scheda">Modifica la scheda</a></p>`;
    else h += `<p class="tenue">Settimana ${w.n} (${dataBreve(w.inizio)}) · ${esc(w.blocco)}${ondaTxt(w)}</p>`;
    if (!P.libera) h += cartaObiettivi(d, w) + `<div class="card"><b>Giorni consigliati</b><p class="tenue" style="font-size:14px">Bachata il martedì sera, tennis il sabato. Ordine A → B → C (→ D). Mai A e C in giorni consecutivi; niente A o C il venerdì.<br>4 sedute: lun A · mer B · gio C · dom D (oppure ven D leggera).<br>3 sedute: lun A · mer B · gio C (o dom C).<br>Solo 2: C e A. L'app se ne accorge da sola quando i giorni non bastano: B salta, i tricipiti vanno in A (al posto dei polpacci) e le croci inverse in C.</p></div>`;
    for (const l of giorniP()) {
      const p = M.pianoSeduta(P, l, d < w.inizio ? w.inizio : d, sto(), {});
      h += `<div class="card"><b>${l} · ${esc(p.nome)}</b>${p.esercizi.map(e => `<div class="tenue" style="font-size:14px">${esc(e.def.nome)}: ${pianoBreve(e)}</div>`).join("")}</div>`;
    }
    vista.innerHTML = h;
  }
  // Verso dicembre: stima di oggi dalla serie migliore delle ultime 3 settimane.
  function cartaObiettivi(d, w) {
    const pr = M.progressoObiettivi(P, S.sedute, d);
    const righe = pr.map(r => {
      const o = r.obiettivo, tr = o.tipo === "trazioni";
      const meta = tr ? `${o.rip}` : `${kg(o.kg)} × ${o.rip}`;
      const ora = r.stima == null ? "nessun dato recente" : tr ? `circa ${r.stima}` : `circa ${kg(r.stima)} × ${o.rip}`;
      const frac = r.stima == null ? 0 : Math.min(1, r.stima / (tr ? o.rip : o.kg));
      return `<div style="margin:8px 0"><div class="fila" style="justify-content:space-between"><b>${esc(o.nome)}</b><span class="tenue3">obiettivo ${meta}</span></div>
        <div style="height:6px;background:var(--pan2);border-radius:3px;margin:4px 0"><div style="height:6px;width:${Math.round(frac * 100)}%;background:${frac >= 1 ? "var(--ok)" : "var(--acc)"};border-radius:3px"></div></div>
        <div class="tenue3">Oggi ${ora}${o.nota ? ` · ${esc(o.nota)}` : ""}</div></div>`;
    }).join("");
    const titolo = w.n <= 16 ? `<b>Verso dicembre</b> <span class="tenue3">· mancano ${Math.max(0, 16 - w.n)} settimane</span>` : `<b>Obiettivi</b> <span class="tenue3">· salgono da soli quando li raggiungi</span>`;
    return `<details class="card"><summary>${titolo}</summary>${righe}<p class="tenue3">Stima dalla tua serie migliore delle ultime 3 settimane (ripetizioni + RIR). È una stima: il numero vero lo dà il test.</p></details>`;
  }
  function pianoBreve(e) {
    const r = e.rip; const uguali = r.every(x => x === r[0]);
    const rip = r[0] == null ? "max" : uguali ? `${r.length} × ${r[0]}` : r.join("/");
    const peso = e.zavorra ? ` · zavorra ${kg(e.kg)} kg` : e.def.tipo === "accessorio" || e.def.tipo === "bilanciere" ? (e.kg == null ? " · carico da trovare" : ` · ${kg(e.kg)} kg`) : "";
    return rip + (e.def.perLato ? " per lato" : "") + peso;
  }

  // ---- crea la bozza della seduta ----
  function voceDaPiano(e, w) {
    const mostraKg = e.def.tipo === "accessorio" || e.def.tipo === "bilanciere" || !!e.zavorra;
    const u = e.ultima;
    return {
      id: e.def.id, n: e.def.n, nome: e.def.nome, tipo: e.def.tipo, inc: e.def.tipo === "bilanciere" ? 2.5 : (e.def.inc || 2),
      perLato: !!e.def.perLato, dischiMacchina: !!e.def.dischiMacchina, nota: e.def.nota || "", motivo: e.motivo || "", rir: e.rir, range: e.range,
      ripTarget: e.rip.slice(), kgPiano: e.kg, mostraKg, lift: e.def.tipo === "bilanciere" ? e.def.lift : null, test: !!e.test, kgPrec: kgRipiego(e, w), alPostoDi: e.def.alPostoDi || null, deload: !!(w && (w.deload || w.taper)),
      ultima: u ? `${u.iniziale ? "(partenza)" : dataBreve(u.data)}: ${M.fatte(u).map(M.fmtSerie).join(", ")}${u.nome && u.id !== e.def.id ? " · " + u.nome : ""}` : "",
      serie: e.rip.map(r => ({ kg: mostraKg ? e.kg : null, rip: r, rir: null, ok: false })),
      tecnica: false, dolore: false, saltato: false, notaUtente: "", aperto: false
    };
  }
  // squat e stacco: carico dell'ultima seduta pesante, per la prima serie andata storta
  function kgRipiego(e, w) {
    if (e.def.tipo !== "bilanciere" || e.test || e.kg == null || !w) return null;
    const u = M.storia(sto(), [e.def.id], oggi()).find(x => !x.deload && x.sett < w.n);
    const k = u ? M.kgDi(u) : null;
    return k != null && k < e.kg ? k : e.kg - (e.kg < 80 ? 2.5 : 5);
  }
  function controlloPrima(v) {
    const s = v.serie[0];
    if (v.controllato || v.kgPrec == null || !s.ok || !v.rir) return;
    const soglia = Math.max(0, v.rir[1] - 2);
    const corta = num(s.rip) != null && num(s.rip) < v.ripTarget[0];
    if (!corta && (s.rir == null || s.rir > soglia)) return;
    if (num(s.kg) <= v.kgPrec) return;
    v.controllato = true;
    for (let j = 1; j < v.serie.length; j++) if (!v.serie[j].ok) v.serie[j].kg = v.kgPrec;
    v.motivo += ` Prima serie più dura del previsto: le altre a ${kg(v.kgPrec)} kg.`;
    toast(`Prima serie più dura del previsto: le altre a ${kg(v.kgPrec)} kg.`);
  }
  function inizia(l, conD) {
    const d = oggi();
    const w = M.settimanaDi(P, d);
    if (!w) return toast("Oggi è fuori dal programma.");
    if (conD == null) conD = S.sedute.some(s => s.seduta === "D" && s.data >= M.lunediDi(d));
    const dueSedute = M.prossimaSeduta(P, sto(), d).senzaB && (l === "A" || l === "C");
    const p = M.pianoSeduta(P, l, d, sto(), { conD, forma: S.forma, dueSedute });
    S.bozza = { id: uid(), data: d, sett: w.n, seduta: l, conD, dueSedute, forma: S.forma, inizio: Date.now(), nota: "", ordine: [], esercizi: {}, riscaldamento: p.riscaldamento, nome: p.nome };
    for (const e of p.esercizi) { const v = voceDaPiano(e, w); S.bozza.ordine.push(v.id); S.bozza.esercizi[v.id] = v; }
    if (doloriOggi().length) Object.assign(S.bozza, { dolori: S.zone.slice(), doloriTesto: S.zoneTesto, adattaAperto: true, adattaScelte: {}, adattaRiemp: [] });
    salvaBozza(); render(); window.scrollTo(0, 0);
  }
  function cambiaConD(conD) {
    const b = S.bozza, w = M.settimanaDi(P, b.data);
    const p = M.pianoSeduta(P, b.seduta, b.data, sto(), { conD, forma: b.forma, dueSedute: b.dueSedute });
    const nuovo = [], es = {};
    for (const e of p.esercizi) {
      const vecchio = Object.values(b.esercizi).find(v => v.id === e.def.id || v.alPostoDi === e.def.id);
      const v = vecchio || voceDaPiano(e, w);
      nuovo.push(v.id); es[v.id] = v;
    }
    for (const v of Object.values(b.esercizi)) if (v.aggiunto) { nuovo.push(v.id); es[v.id] = v; }
    b.ordine = nuovo; b.esercizi = es; b.conD = conD; salvaBozza(); render();
  }

  // ---- vista seduta ----
  function vSeduta() {
    const b = S.bozza;
    const fatteN = Object.values(b.esercizi).reduce((n, v) => n + v.serie.filter(s => s.ok).length, 0);
    const totN = Object.values(b.esercizi).reduce((n, v) => n + (v.saltato ? 0 : v.serie.length), 0);
    let h = `<div class="fila"><h1 class="cresci">${b.seduta} · ${esc(b.nome)}</h1><span class="pill">${fatteN}/${totN}</span></div>
      <p class="tenue">${dataBreve(b.data)} ${P.libera ? "" : ` · settimana ${b.sett}`}${b.forma === "giu" ? " · giornata no" : b.forma === "rosso" ? " · giornata rossa" : ""}${b.dueSedute ? " · settimana da 2" : ""}${b.modifica ? " · modifica" : ""}${doloriBozza(b).length ? " · dolore: " + esc(elencoDolori(doloriBozza(b))) : ""}
      ${b.adattaAperto ? "" : ` · <a href="#" data-az="adattaApri">${doloriBozza(b).length ? "cambia" : "Fa male qualcosa?"}</a>`}</p>
      ${b.adattaAperto ? pannelloDolori(b) : ""}
      <details class="card" style="padding:10px 14px"><summary>Riscaldamento</summary><p style="font-size:14px">${esc(b.riscaldamento)}</p></details>`;
    if (b.seduta === "C" && !P.libera) h += `<div class="fila" style="margin:6px 0"><span class="tenue cresci" style="font-size:14px">Questa settimana fai anche D?</span>
      <button class="btn piccolo ${b.conD ? "prim" : ""}" data-az="conD" data-v="1">Sì</button><button class="btn piccolo ${!b.conD ? "prim" : ""}" data-az="conD" data-v="0">No</button></div>`;
    for (const id of b.ordine) h += cartaEsercizio(b.esercizi[id]);
    h += `<div class="card"><label class="etich" for="notaSed">Note della seduta</label><textarea id="notaSed" data-campo="notaSeduta" placeholder="Sensazioni, dolori, cose da ricordare">${esc(b.nota)}</textarea></div>
      <button class="btn prim largo" style="min-height:56px;font-size:18px" data-az="fine">Fine seduta</button>
      <div class="fila" style="margin-top:10px"><button class="btn piccolo cresci" data-az="annulla">Annulla seduta</button></div>`;
    vista.innerHTML = h;
  }
  // Esercizi da adattare al dolore: per ognuno sostituisci, salta o tieni; poi esercizi per
  // recuperare il volume perso, scelti tra i muscoli rimasti indietro nella settimana.
  function contestoSostituti(b) {
    const conStoria = new Set();
    for (const s of sto()) if (s.data < b.data) for (const id of Object.keys(s.esercizi || {})) conStoria.add(id);
    return {
      curatiDi: v => new Set(altPer(v).map(a => (K.di(a.id) || {}).chiave).filter(Boolean)),
      conStoria: e => [e.id, ...e.ids].some(id => conStoria.has(id)),
      esclusi: new Set(b.ordine.map(id => (K.di(id) || {}).chiave).filter(Boolean))
    };
  }
  function vociBozza(b) {
    return b.ordine.map(id => b.esercizi[id]).map(v => ({ id: v.id, alPostoDi: v.alPostoDi, nome: v.nome, serie: v.serie.length, iniziato: v.serie.some(s => s.ok), saltato: v.saltato }));
  }
  function proposteDolore(b) {
    const ds = doloriBozza(b), ctx = contestoSostituti(b);
    const prop = K.propostaDolore(vociBozza(b).filter(v => !v.saltato), ds, ctx);
    for (const p of prop) if (b.adattaScelte[p.id] && (["salta", "tieni"].includes(b.adattaScelte[p.id]) || p.opzioni.some(o => o.e.chiave === b.adattaScelte[p.id]))) p.scelta = b.adattaScelte[p.id];
    // volume della settimana dopo le scelte: le serie saltate mancano, i sostituti contano
    const oggiEs = vociBozza(b).filter(v => !v.saltato).map(v => {
      const p = prop.find(x => x.id === v.id);
      if (!p || p.scelta === "tieni") return { id: v.id, serie: v.serie };
      return p.scelta === "salta" ? null : { id: "cat." + p.scelta, serie: v.serie };
    }).filter(Boolean);
    const vol = K.volumeSettimana(P, M, sto(), b.data, oggiEs, b.seduta);
    const esclusi = new Set([...ctx.esclusi, ...prop.map(p => p.scelta)]);
    const riemp = prop.some(p => p.scelta === "salta") ? K.riempitivi(ds, Object.assign({}, ctx, { esclusi, mancano: vol ? vol.mancano : {} })) : [];
    return { ds, prop, vol, riemp };
  }
  function pannelloDolori(b) {
    const { ds, prop, vol, riemp } = proposteDolore(b);
    let h = `<div class="card" style="border:2px solid var(--warn)"><b>Dolore oggi: adatto la seduta</b>
      <p class="tenue3">Vale solo per oggi: il programma non cambia.</p>${sceltaZone(b.dolori || [], b.doloriTesto || "", "zonaSed", "doloriTestoSed")}`;
    if (!ds.length) h += `<p class="tenue3" style="margin-top:8px">Scegli una zona o scrivi dove fa male.</p>`;
    else if (!prop.length) h += `<p style="margin-top:8px">Nessun esercizio ancora da fare carica ${esc(elencoDolori(ds))}. Se qualcosa fa male lo stesso, usa Cambia o Salta.</p>`;
    else {
      h += `<p style="margin-top:8px;font-size:14px">Questi caricano ${esc(elencoDolori(ds))}:</p>`;
      for (const p of prop) {
        h += `<div style="margin:8px 0"><div><b>${esc(p.nome)}</b> <span class="tenue3">· ${p.serie} serie · ${p.livello === 2 ? "carica molto" : "carica un po'"}</span></div>
          <select data-campo="adattaScelta" data-id="${esc(p.id)}" style="margin-top:4px">
            ${p.opzioni.map(o => `<option value="${esc(o.e.chiave)}" ${p.scelta === o.e.chiave ? "selected" : ""}>Sostituisci: ${esc(o.e.nome)}${o.rischio ? " (tocca un po' la zona)" : ""}</option>`).join("")}
            <option value="salta" ${p.scelta === "salta" ? "selected" : ""}>Salta</option>
            <option value="tieni" ${p.scelta === "tieni" ? "selected" : ""}>Tieni (leggero, fermati se fa male)</option>
          </select></div>`;
      }
      if (riemp.length) h += `<p style="margin-top:10px;font-size:14px">Per recuperare le serie saltate (muscoli indietro nella settimana):</p>` + riemp.map(r =>
        `<label class="fila" style="margin:4px 0;font-size:14px"><input type="checkbox" data-campo="adattaRiemp" data-k="${esc(r.e.chiave)}" ${b.adattaRiemp.includes(r.e.chiave) ? "checked" : ""} style="width:auto">
          <span>${esc(r.e.nome)} · ${r.serie} serie <span class="tenue3">(${esc(K.MUSCOLI[r.muscolo][0].toLowerCase())}${r.mancano ? `, ne mancano ${r.mancano}` : ", prioritario"})</span></span></label>`).join("");
      if (vol) {
        const toccati = [...new Set(prop.flatMap(p => (K.di(p.id) || { primari: [] }).primari))].filter(m => vol.programma[m]);
        if (toccati.length) h += `<details class="tenue3" style="margin-top:8px"><summary>Settimana per muscolo (serie)</summary>${toccati.map(m => {
          const r = x => Math.round(x[m] || 0);
          return `<div>${esc(K.MUSCOLI[m][0])}: fatte ${r(vol.fatte)} + oggi ${r(vol.oggi)} + in programma ${r(vol.previste)} su ${r(vol.programma)}${vol.mancano[m] ? ` · mancano ${vol.mancano[m]}` : ""}</div>`;
        }).join("")}<div style="margin-top:4px">Fatte = sedute di questa settimana; in programma = sedute A, B, C non ancora fatte.</div></details>`;
      }
    }
    h += `<div class="fila" style="margin-top:10px">${prop.length ? `<button class="btn prim cresci" data-az="adattaApplica">Applica</button>` : ""}<button class="btn cresci" data-az="adattaChiudi">${prop.length ? "Lascia com'è" : "Chiudi"}</button></div></div>`;
    return h;
  }
  function applicaDolore() {
    const b = S.bozza, { ds, prop, riemp } = proposteDolore(b);
    const nome = elencoDolori(ds);
    let n = 0;
    for (const p of prop) {
      if (p.scelta === "tieni") continue;
      if (p.scelta === "salta") { const v = b.esercizi[p.id]; v.saltato = true; v.motivo = `Saltato oggi per il dolore (${nome}). ` + v.motivo; n++; continue; }
      scegliAlternativa(p.id, null, null, p.scelta, true);
      const v = Object.values(b.esercizi).find(x => x.id === "cat." + p.scelta || (K.di(x.id) || {}).chiave === p.scelta);
      if (v) v.motivo = `Oggi per il dolore (${nome}). ` + v.motivo;
      n++;
    }
    for (const r of riemp.filter(r => b.adattaRiemp.includes(r.e.chiave))) { aggiungiDaCatalogo(r.e, r.serie, `Aggiunto oggi per recuperare le serie di ${K.MUSCOLI[r.muscolo][0].toLowerCase()} perse per il dolore.`); n++; }
    b.adattaAperto = false; b.adattato = true;
    salvaBozza(); render(); window.scrollTo(0, 0);
    toast(n ? `Seduta adattata: ${n} ${n === 1 ? "modifica" : "modifiche"}.` : "Nessuna modifica.");
  }

  // muscoli e foto dal catalogo (valgono anche per gli id del programma e delle alternative)
  function muscoliDi(id) {
    const e = K.di(id);
    if (!e) return "";
    const n = m => (K.MUSCOLI[m] || [m])[0];
    return e.primari.map(n).join(", ") + (e.secondari.length ? " · anche " + e.secondari.map(m => n(m).toLowerCase()).join(", ") : "");
  }
  // due pose (inizio, fine) che si alternano come una gif
  function fotoEs(id, cls) {
    const e = K.di(id);
    if (!e || !e.foto) return "";
    const f = "img/" + encodeURIComponent(e.foto);
    return `<span class="anim ${cls}"><img src="${f}-0.jpg" alt="" loading="lazy"><img src="${f}-1.jpg" alt="" loading="lazy"></span>`;
  }
  function cartaEsercizio(v) {
    const fatte = v.serie.filter(s => s.ok).length;
    const chiuso = v.saltato || (fatte === v.serie.length && fatte > 0);
    const rir = v.rir ? `RIR ${v.rir[0]}${v.rir[1] !== v.rir[0] ? "-" + v.rir[1] : ""}` : "";
    const rip = v.ripTarget.every(x => x === v.ripTarget[0]) ? `${v.ripTarget.length} × ${v.ripTarget[0] ?? "max"}` : v.ripTarget.join("/");
    const peso = v.mostraKg ? (v.kgPiano == null ? " · carico ?" : ` @ ${kg(v.kgPiano)} kg${v.dischiMacchina ? ` (${kg(v.kgPiano / 2)} per lato)` : ""}`) : "";
    let h = `<div class="card es ${chiuso ? "chiuso" : ""}" id="es-${esc(v.id)}">
      <div class="es-testa"><span class="es-num">${esc(v.n || "")}</span><span class="es-nome">${esc(v.nome)}${v.perLato ? ' <small class="tenue3">per lato</small>' : ""}${muscoliDi(v.id) ? `<span class="es-muscoli">${esc(muscoliDi(v.id))}</span>` : ""}</span>${fotoEs(v.id, "mini") ? `<button class="es-foto" data-az="info" data-id="${esc(v.id)}" aria-label="Foto e muscoli">${fotoEs(v.id, "mini")}</button>` : ""}</div>
      <div class="es-piano">${v.test ? '<span class="pill">test</span> ' : ""}${rip}${peso}${rir ? " · " + rir : ""}</div>`;
    if (v.alPostoDi) h += `<div class="es-motivo">Al posto di ${esc(nomeDi(v.alPostoDi))}.</div>`;
    if (v.aggiunto) h += `<div class="es-motivo">Aggiunto solo per oggi. <a href="#" data-az="togliAggiunto" data-id="${esc(v.id)}">Togli</a></div>`;
    if (v.motivo) h += `<div class="es-motivo">${esc(v.motivo)}</div>`;
    if (P.libera && v.nota) h += `<div class="es-ultima">${esc(v.nota)}</div>`;
    if (v.ultima) h += `<div class="es-ultima">Ultima volta ${esc(v.ultima)}</div>`;
    if (v.lift) {
      const kl = v.serie[0].kg ?? v.kgPiano, av = M.avvicinamento(kl, v.lift, v.test), ds = M.dischi(kl);
      if (av.length) h += `<details class="es-avv"><summary>Avvicinamento${ds ? ` · per lato a ${kg(kl)}: ${ds.length ? ds.map(kg).join(" + ") : "solo bilanciere"}` : ""}</summary>${av.map(x => `${kg(x.kg)}×${x.rip}`).join(" · ")}<br><span class="tenue3">Recupero breve tra queste, 2-3 minuti prima della prima serie di lavoro. Bilanciere da 20 kg.</span></details>`;
    }
    if (v.saltato) {
      h += `<div class="es-azioni"><button class="btn" data-az="salta" data-id="${esc(v.id)}">Riprendi esercizio</button></div></div>`;
      return h;
    }
    v.serie.forEach((s, i) => {
      h += `<div class="serie ${s.ok ? "fatta" : ""}"><span class="n">${i + 1}</span>`;
      if (v.mostraKg) h += passo(v.id, i, "kg", s.kg, "kg");
      else h += `<span class="tenue3" style="align-self:center;text-align:center">${v.tipo === "trazioni" ? "corpo libero" : v.tipo === "salti" ? "esplosivi" : ""}</span>`;
      h += passo(v.id, i, "rip", s.rip, "rip");
      h += `<button class="ok ${s.ok ? "si" : ""}" data-az="ok" data-id="${esc(v.id)}" data-i="${i}" aria-label="Conferma serie ${i + 1}">✓</button>`;
      if (s.ok && v.tipo !== "salti") h += `<div class="rir"><span>RIR</span>${[0, 1, 2, 3, 4].map(r => `<button class="${s.rir === r ? "si" : ""}" data-az="rir" data-id="${esc(v.id)}" data-i="${i}" data-v="${r}">${r === 4 ? "4+" : r}</button>`).join("")}</div>`;
      h += `</div>`;
      // serie divisa: stesse ripetizioni obiettivo, il resto con un peso più basso
      (s.drop || []).forEach((d, k) => {
        h += `<div class="serie scalo ${s.ok ? "fatta" : ""}"><span class="n" aria-hidden="true">↳</span>${passo(v.id, i, "kg", d.kg, "kg", k)}${passo(v.id, i, "rip", d.rip, "rip", k)}
          <button class="togli" data-az="togliScalo" data-id="${esc(v.id)}" data-i="${i}" data-s="${k}" aria-label="Togli il secondo peso">✕</button></div>`;
      });
      if (s.drop && s.drop.length) h += `<div class="scalo-tot" id="tot-${esc(v.id)}-${i}">${totScalo(v, i)}</div>`;
    });
    const alt = altPer(v);
    h += `<div class="es-azioni">
      <button class="btn" data-az="piuSerie" data-id="${esc(v.id)}">+ serie</button>
      ${v.mostraKg ? `<button class="btn" data-az="dividi" data-id="${esc(v.id)}">Dividi serie</button>` : ""}
      ${v.serie.length > 1 ? `<button class="btn" data-az="menoSerie" data-id="${esc(v.id)}">− serie</button>` : ""}
      ${v.tipo === "bilanciere" || v.tipo === "trazioni" ? `<button class="btn ${v.tecnica ? "attivo" : ""}" data-az="tecnica" data-id="${esc(v.id)}">${v.tipo === "trazioni" ? "ROM peggiorato" : "Tecnica peggiorata"}</button>` : ""}
      ${v.tipo === "bilanciere" ? `<button class="btn ${v.dolore ? "attivo" : ""}" data-az="dolore" data-id="${esc(v.id)}">Dolore</button>` : ""}
      <button class="btn" data-az="cambia" data-id="${esc(v.id)}">Cambia</button>
      <button class="btn" data-az="salta" data-id="${esc(v.id)}">Salta</button>
      <button class="btn" data-az="info" data-id="${esc(v.id)}">Info</button></div>`;
    if (S.sotto && S.sotto.id === v.id) h += sottopannello(v, alt);
    h += `</div>`;
    return h;
  }
  // sk: indice del peso scalato dentro la serie (serie divisa); assente per la serie normale
  function passo(id, i, campo, val, u, sk) {
    const vuoto = val == null || val === "";
    const ds = sk != null ? ` data-s="${sk}"` : "";
    return `<div class="passo ${vuoto ? "vuoto" : ""}"><button data-az="passo" data-id="${esc(id)}" data-i="${i}"${ds} data-c="${campo}" data-d="-1" aria-label="meno">−</button>
      <input inputmode="decimal" data-campo="serie" data-id="${esc(id)}" data-i="${i}"${ds} data-c="${campo}" value="${vuoto ? "" : esc(campo === "kg" ? kg(val) : val)}" placeholder="?" aria-label="${sk != null ? u + " dopo lo scalo" : u}">
      <span class="u">${u}</span><button data-az="passo" data-id="${esc(id)}" data-i="${i}"${ds} data-c="${campo}" data-d="1" aria-label="più">+</button></div>`;
  }
  // ---- serie divisa (scalo nella stessa serie) ----
  const obiettivoSerie = (v, i) => num(v.ripTarget[i] ?? v.ripTarget[v.ripTarget.length - 1]) ?? num(v.serie[i].rip) ?? 0;
  function totScalo(v, i) {
    const s = v.serie[i], parti = [num(s.rip) || 0].concat((s.drop || []).map(d => num(d.rip) || 0));
    const tot = parti.reduce((a, x) => a + x, 0), ob = obiettivoSerie(v, i);
    return `Totale ${parti.join(" + ")} = ${tot}${ob ? " su " + ob : ""}${ob && tot < ob ? " · mancano " + (ob - tot) : ""}`;
  }
  // con un solo scalo ancora non toccato, le sue ripetizioni completano l'obiettivo
  function ricalcolaScalo(v, i) {
    const s = v.serie[i];
    if (!s.drop || s.drop.length !== 1 || !s.drop[0].auto) return;
    s.drop[0].rip = Math.max(1, obiettivoSerie(v, i) - (num(s.rip) || 0));
  }
  function dividiSerie(v) {
    let i = v.serie.findIndex(s => !s.ok);
    if (i < 0) i = v.serie.length - 1;
    const s = v.serie[i], ob = obiettivoSerie(v, i);
    const daKg = num((s.drop && s.drop.length ? s.drop[s.drop.length - 1] : s).kg) ?? v.kgPiano ?? 0;
    s.drop = s.drop || [];
    if (!s.drop.length && (num(s.rip) ?? ob) >= ob) s.rip = Math.max(1, ob - 3);
    const prima = s.drop.length === 0;
    s.drop.push({ kg: Math.max(0, +(daKg - v.inc).toFixed(2)), rip: 1, auto: prima });
    if (prima) ricalcolaScalo(v, i); else s.drop[s.drop.length - 1].rip = 2;
    toast(`Serie ${i + 1} divisa: a ${kg(num(s.kg) ?? 0)} kg quante ne riesci, poi a ${kg(s.drop[s.drop.length - 1].kg)} kg fino a ${ob}. Correggi i numeri e tocca ✓.`, 4500);
  }
  function nomeDi(id) {
    for (const l of Object.keys(P.sedute)) { const e = P.sedute[l].esercizi.find(x => x.id === id); if (e) return e.nome; }
    return id;
  }
  function defDi(id) {
    // con una scheda propria lo stesso esercizio può stare in più giorni: prima quello di oggi
    const q = P.libera && S.bozza && P.sedute[S.bozza.seduta];
    const e = q && q.esercizi.find(x => x.id === id);
    if (e) return e;
    for (const l of Object.keys(P.sedute)) { const e = P.sedute[l].esercizi.find(x => x.id === id); if (e) return e; }
    return null;
  }
  function ondaTxt(w) { return w.onda === "F" ? " · panca pesante" : w.onda === "I" ? " · panca 8-10" : ""; }
  function altPer(v) { return S.alternative[v.alPostoDi || v.id] || []; }
  function sottopannello(v, alt) {
    if (S.sotto.tipo === "info") {
      const d = defDi(v.alPostoDi || v.id);
      const foto = fotoEs(v.id, "grande");
      return `<div class="card" style="margin:10px 0 0;background:var(--pan2)">
        ${foto ? `${foto}<p class="tenue3" style="font-size:11px;margin:2px 0 8px">Foto: free-exercise-db, pubblico dominio. Le due pose si alternano: inizio e fine del movimento.</p>` : ""}
        ${muscoliDi(v.id) ? `<p style="font-size:14px"><b>Muscoli:</b> ${esc(muscoliDi(v.id))}</p>` : ""}
        ${v.nota ? `<p style="font-size:14px">${esc(v.nota)}</p>` : ""}
        ${d && d.nota && v.alPostoDi ? `<p class="tenue3">Originale: ${esc(d.nota)}</p>` : ""}
        <label class="etich">Nota per questo esercizio</label>
        <input data-campo="notaEs" data-id="${esc(v.id)}" value="${esc(v.notaUtente)}" placeholder="es. macchina 3, sedile 4">
        <div class="fila" style="margin-top:8px"><button class="btn piccolo" data-az="chiediCoach" data-id="${esc(v.id)}">Chiedi al coach come si fa</button></div></div>`;
    }
    let h = `<div class="card" style="margin:10px 0 0;background:var(--pan2)"><b style="font-size:14px">Cambia esercizio solo per oggi</b>`;
    if (v.alPostoDi) h += `<button class="btn piccolo largo" style="margin-top:8px" data-az="scegliAlt" data-id="${esc(v.id)}" data-alt="">Torna a ${esc(nomeDi(v.alPostoDi))}</button>`;
    for (const a of alt) {
      if (a.id === v.id) continue;
      h += `<button class="btn piccolo largo" style="margin-top:8px;justify-content:flex-start;text-align:left;min-height:48px" data-az="scegliAlt" data-id="${esc(v.id)}" data-alt="${esc(a.id)}">
        <span><b>${esc(a.nome)}</b>${a.quando === "dolore" ? " · se fa male" : a.quando === "occupato" ? " · se occupato" : ""}<br><small>${esc(a.nota || "")}</small></span></button>`;
    }
    h += `<label class="etich" for="cercaEs" style="display:block;margin-top:12px">Tutti gli esercizi</label>
      <input id="cercaEs" data-id="${esc(v.id)}" value="${esc(S.cerca)}" placeholder="Cerca: nome, muscolo o attrezzo (es. spalle, cavi)" autocomplete="off">
      <div class="rir pront" style="flex-wrap:wrap;margin-top:6px">${["petto", "schiena", "spalle", "bicipiti", "tricipiti", "gambe", "glutei", "addome"].map(q => `<button class="${S.cerca === q ? "si" : ""}" data-az="cercaChip" data-id="${esc(v.id)}" data-q="${q}">${q}</button>`).join("")}</div>
      <div id="risCerca" style="max-height:55vh;overflow-y:auto;margin-top:6px">${risultatiCerca(v)}</div></div>`;
    return h;
  }
  // ultimo record per ogni id dello storico, per mostrare "ultima volta" nei risultati
  function ultimiPerId(prima) {
    const m = new Map();
    for (const s of sto()) if (s.data < prima) for (const [id, es] of Object.entries(s.esercizi || {})) { const u = m.get(id); if ((!u || u.data < s.data) && M.fatte(es).length) m.set(id, Object.assign({ data: s.data }, es)); }
    return m;
  }
  function risultatiCerca(v) {
    const b = S.bozza, orig = K.di(v.alPostoDi || v.id), ds = doloriBozza(b);
    const ctx = contestoSostituti(b);
    const base = K.tutti().filter(e => !ctx.esclusi.has(e.chiave) && (e.tipo !== "s" || (orig && orig.tipo === "s")));
    const q = S.cerca.trim();
    let lista, parziale = false;
    if (q) ({ risultati: lista, parziale } = K.cerca(q, { lista: base }));
    else {
      const ord = K.sostituti(orig, Object.assign({}, ctx, { curati: ctx.curatiDi(v), dolori: [] })).map(o => o.e);
      lista = ord.filter(e => base.includes(e));
    }
    // quelli che caricano molto la zona dolente vanno in fondo
    if (ds.length) lista = lista.filter(e => K.rischio(e, ds) < 2).concat(lista.filter(e => K.rischio(e, ds) >= 2));
    const ult = ultimiPerId(b.data);
    let h = parziale ? `<p class="tenue3">Nessun esercizio con tutte le parole: i più vicini.</p>` : !q ? `<p class="tenue3">Prima quelli per lo stesso muscolo.</p>` : "";
    h += lista.slice(0, 80).map(e => {
      const u = [e.id, ...e.ids].map(id => ult.get(id)).filter(Boolean).sort((a, c) => (a.data < c.data ? 1 : -1))[0];
      const r = K.rischio(e, ds);
      const muscoli = e.primari.map(m => K.MUSCOLI[m][0]).join(", ");
      return `<button class="btn piccolo largo" style="margin-top:6px;justify-content:flex-start;text-align:left;min-height:48px" data-az="scegliCat" data-id="${esc(v.id)}" data-k="${esc(e.chiave)}">
        <span><b>${esc(e.nome)}</b>${r ? ` <span style="color:var(--warn)">⚠ ${r === 2 ? "carica" : "tocca"} ${esc(elencoDolori(ds.filter(d => K.rischio(e, [d]))))}</span>` : ""}<br><small>${esc(muscoli)}${u ? ` · ultima ${dataBreve(u.data)}: ${esc(M.fatte(u).map(M.fmtSerie).slice(0, 3).join(", "))}` : ""}</small></span></button>`;
    }).join("");
    if (!lista.length) h += `<p class="tenue3">Nessun esercizio trovato.</p>`;
    if (q) h += `<button class="btn piccolo largo" style="margin-top:8px" data-az="altLibero" data-id="${esc(v.id)}">Usa «${esc(q)}» come esercizio nuovo</button>`;
    return h;
  }
  // da una riga del catalogo all'alternativa per il motore: id con cui si salva (quello
  // dell'alternativa se esiste già, altrimenti "cat.*"), id da cui ritrovare i carichi
  // Primo carico se l'esercizio non è mai stato fatto: dall'esercizio parente (es. spinta a 75° ≈
  // military seduto), se ha uno storico; altrimenti dal carico di partenza del programma.
  function altDaCatalogo(e) {
    let kgBase = null;
    const rif = e.rif && K.tutti().find(x => x.chiave === e.rif.chiave);
    const u = rif && M.storia(sto(), [rif.id, ...rif.ids], S.bozza ? S.bozza.data : oggi()).find(x => !x.deload && M.kgDi(x));
    if (u) kgBase = { kg: Math.round(M.kgDi(u) * e.rif.fattore / e.inc) * e.inc, range: u.range || rif.range, da: rif.nome.toLowerCase() };
    const prog = e.ids.map(defDi).find(d => d && d.tipo === "accessorio" && d.kg != null);
    if (!kgBase && prog) kgBase = { kg: prog.kg, range: prog.range };
    return { id: e.ids.find(id => id.startsWith("alt.")) || e.id, nome: e.nome, inc: e.inc, nota: "", storiaIds: [e.id, ...e.ids], rangeSensato: e.range, kgBase,
      corpo: e.tipo !== "k", esplosivo: e.tipo === "s", zavorrabile: e.tipo === "c" && e.inc > 0, perLato: e.perLato };
  }
  // corpo libero: il campo dei kg solo se zavorrabile o già zavorrato; i salti come i salti
  function tipoDaAlt(nv, alt, kgP) {
    if (alt.esplosivo) { nv.tipo = "salti"; nv.mostraKg = false; }
    else if (alt.corpo && !kgP && !alt.zavorrabile) { nv.tipo = "corpo"; nv.mostraKg = false; }
    if (!nv.mostraKg) nv.serie.forEach(s => { s.kg = null; });
  }
  function aggiungiDaCatalogo(e, serie, motivo) {
    const b = S.bozza, w = M.settimanaDi(P, b.data);
    const alt = altDaCatalogo(e);
    const defO = { id: alt.id, n: "+", nome: e.nome, tipo: "accessorio", serie, range: e.range.slice(), inc: alt.inc || 2.5 };
    const p = M.pianoAlternativa(P, defO, alt, b.data, sto(), b.data);
    const u = M.storia(sto(), alt.storiaIds, b.data)[0];
    const nv = voceDaPiano(Object.assign(p, { ultima: u || null }), w);
    Object.assign(nv, { alPostoDi: null, aggiunto: true, perLato: e.perLato, motivo: motivo + " " + nv.motivo });
    nv.serie.forEach(s => { s.kg = p.kg; });
    tipoDaAlt(nv, alt, p.kg);
    if (b.esercizi[nv.id]) return;
    b.ordine.push(nv.id); b.esercizi[nv.id] = nv;
  }
  function scegliAlternativa(idVoce, altId, nomeLibero, catChiave, silenzioso) {
    const b = S.bozza, v = b.esercizi[idVoce];
    const origId = v.alPostoDi || v.id;
    const defO = defDi(origId) || { id: origId, nome: v.nome, tipo: "accessorio", inc: v.inc || 2.5, serie: v.serie.length, range: v.range || [8, 12] };
    const w = M.settimanaDi(P, b.data);
    let nv;
    if (!altId && !nomeLibero && !catChiave) {
      const p = M.pianoSeduta(P, b.seduta, b.data, sto(), { conD: b.conD, forma: b.forma, dueSedute: b.dueSedute });
      const e = p.esercizi.find(x => x.def.id === origId);
      nv = voceDaPiano(e, w);
    } else {
      let alt;
      if (catChiave) alt = altDaCatalogo(K.tutti().find(x => x.chiave === catChiave));
      else if (nomeLibero) alt = { id: "alt.libero." + nomeLibero.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "_").slice(0, 30), nome: nomeLibero, inc: defO.inc || 2.5, nota: "" };
      else {
        const a = altPer(v).find(x => x.id === altId), ce = a && K.di(a.id);
        // alternativa del coach: nome e nota suoi, carichi anche dagli altri id dello stesso esercizio
        alt = a && ce ? Object.assign(altDaCatalogo(ce), { id: a.id, nome: a.nome, nota: a.nota || "", kgDa: a.kgDa, inc: a.inc || ce.inc }) : a;
      }
      if (!alt) return;
      const e = M.pianoAlternativa(P, defO, alt, b.data, sto(), b.data);
      const pOrig = M.adattaForma({ settimana: w, esercizi: [e] }, b.forma).esercizi[0];
      const u = M.storia(sto(), alt.storiaIds || [alt.id], b.data)[0];
      nv = voceDaPiano(Object.assign(pOrig, { ultima: u || null }), w);
      nv.alPostoDi = origId;
      nv.mostraKg = true;
      if (alt.perLato != null) nv.perLato = alt.perLato;
      nv.serie.forEach(s => { s.kg = e.kg; });
      tipoDaAlt(nv, alt, e.kg);
    }
    const i = b.ordine.indexOf(idVoce);
    delete b.esercizi[idVoce];
    b.ordine[i] = nv.id; b.esercizi[nv.id] = nv;
    if (silenzioso) return;
    S.sotto = null; salvaBozza(); render();
    const el = document.getElementById("es-" + nv.id); el && el.scrollIntoView({ block: "start" });
  }

  async function fineSeduta() {
    const b = S.bozza;
    const nonConf = Object.values(b.esercizi).reduce((n, v) => n + (v.saltato ? 0 : v.serie.filter(s => !s.ok).length), 0);
    if (nonConf && !confirm(`${nonConf} serie non confermate: verranno ignorate. Chiudo la seduta?`)) return;
    const dolori = doloriBozza(b);
    const rec = { id: b.id, data: b.data, sett: b.sett, seduta: b.seduta, nomeSeduta: b.nomeSeduta || (P.libera && !b.modifica ? b.nome : undefined), conD: b.conD, dueSedute: b.dueSedute || undefined, forma: b.forma, dolori: dolori.length ? dolori : undefined, nota: b.nota, durataMin: b.modifica ? b.durataMin : Math.round((Date.now() - b.inizio) / 60000), esercizi: {} };
    for (const id of b.ordine) {
      const v = b.esercizi[id];
      const serie = v.serie.filter(s => s.ok).map(s => {
        const x = { kg: v.mostraKg ? num(s.kg) : null, rip: num(s.rip), rir: s.rir };
        const drop = (s.drop || []).map(d => ({ kg: num(d.kg), rip: num(d.rip) })).filter(d => d.rip > 0);
        if (drop.length) x.drop = drop;
        return x;
      });
      if (!serie.length && !v.saltato) continue;
      rec.esercizi[id] = { nome: v.nome, range: v.range, ripTarget: v.ripTarget, kgPiano: v.kgPiano, deload: v.deload, tecnica: v.tecnica, dolore: v.dolore || undefined, saltato: v.saltato, nota: v.notaUtente || undefined, alPostoDi: v.alPostoDi || undefined, aggiunto: v.aggiunto || undefined, test: v.test || undefined, serie };
    }
    await DB.metti("sedute", rec);
    S.sedute = S.sedute.filter(s => s.id !== rec.id).concat(rec);
    S.bozza = null; await DB.kvMetti("bozza", null);
    S.riepilogo = rec.id; S.forma = "ok"; S.pront = {}; S.zone = []; S.zoneTesto = ""; S.zoneViste = false;
    await segnaDrive({ cambiata: rec.id });
    S.imp.daSalvare = true; await salvaImp();
    vibra(); render(); window.scrollTo(0, 0);
    sincronizzaDrive();
  }
  function vRiepilogo() {
    const s = S.sedute.find(x => x.id === S.riepilogo);
    if (!s) { S.riepilogo = null; return vOggi(); }
    const t = M.testoSeduta(P, s);
    if (P.libera && !S.imp.driveUrl) {
      vista.innerHTML = `<h1>Allenamento salvato ✓</h1><p class="tenue">${s.durataMin ? s.durataMin + " minuti · " : ""}è già sul telefono.</p>
        <button class="btn prim largo" style="min-height:56px;font-size:18px" data-az="esporta">${S.imp.daSalvare ? "Salva su Google Drive" : "Salva di nuovo su Google Drive"}</button>
        <p class="tenue3" style="margin-top:6px">Tocca <b>Drive</b>, scegli la tua cartella e conferma. Ogni file contiene tutto lo storico: basta tenere l'ultimo.</p>
        <pre class="testo">${esc(t)}</pre>
        <button class="btn largo" style="margin-top:10px" data-az="chiudiRiepilogo">Fatto</button>`;
      return;
    }
    vista.innerHTML = `<h1>Seduta salvata ✓</h1><p class="tenue">${s.durataMin ? s.durataMin + " minuti · " : ""}come sul taccuino:</p>
      <pre class="testo">${esc(t)}</pre>
      <div class="fila"><button class="btn cresci" data-az="copia">Copia</button><button class="btn cresci" data-az="condividiTesto">Condividi</button></div>
      <p class="tenue3" id="statoDrive" style="margin-top:10px">${testoDrive()}</p>
      <button class="btn largo" style="margin-top:4px" data-az="esporta">Backup completo (con foto)</button>
      <button class="btn largo" style="margin-top:10px" data-az="chiudiRiepilogo">Fatto</button>`;
  }

  // ================= CORPO =================
  // Vita ogni settimana; le altre ogni 4 settimane con le foto (errore di misura 0,5-1 cm).
  const MISURE = [
    ["vita", "Vita all'ombelico", "All'altezza dell'ombelico, a fine espirazione normale, pancia rilassata (non tirarla dentro)."],
    ["spalle", "Spalle", "Nel punto più largo dei deltoidi, braccia rilassate lungo i fianchi. Meglio con un aiuto o davanti allo specchio."],
    ["petto", "Petto", "All'altezza dei capezzoli, sotto le ascelle, a metà espirazione."],
    ["braccio", "Braccio dx", "A metà tra la punta della spalla e la punta del gomito, braccio rilassato lungo il fianco."],
    ["coscia", "Coscia dx", "A metà tra la piega dell'inguine e la rotula, in piedi, peso su entrambe le gambe."]];
  const POSE = [["fronte", "Fronte"], ["lato", "Lato"], ["retro", "Retro"]];
  function vCorpo() {
    const d = S.corpoData || oggi();
    const e = S.corpo.find(x => x.id === d) || { id: d, data: d, misure: {}, foto: {} };
    let h = `<h1>Corpo</h1><div class="card">
      <div class="fila"><input type="date" value="${d}" data-campo="corpoData" style="max-width:180px"><span class="tenue3 cresci">Pesati al mattino, dopo il bagno, prima di mangiare.</span></div>
      <div class="griglia2" style="margin-top:10px">
        <div class="campo"><label>Peso (kg)</label><input inputmode="decimal" data-campo="corpo" data-k="peso" value="${esc(e.peso != null ? kg(e.peso) : "")}"></div>
        ${MISURE.map(([k, t]) => `<div class="campo"><label>${t} (cm)</label><input inputmode="decimal" data-campo="corpo" data-k="${k}" value="${esc(e.misure && e.misure[k] != null ? kg(e.misure[k]) : "")}"></div>`).join("")}
      </div>
      <p class="tenue3">Vita una volta a settimana, insieme al peso. Le altre misure e le foto ogni 4 settimane, stesso giorno: al mattino, a digiuno, prima dell'allenamento (mai dopo: il pump gonfia). Lascia vuoto quello che non misuri.</p>
      <details class="tenue3" style="margin-top:4px"><summary>Come misurare</summary><p>Metro da sarta non elastico, aderente senza schiacciare la pelle, parallelo al pavimento. Due misure e la media; se differiscono di oltre mezzo centimetro, una terza.</p><ul>${MISURE.map(([, t, c]) => `<li><b>${t}</b>: ${c}</li>`).join("")}</ul><p>Senza metro: un cordino non elastico, segna il punto con le dita e misuralo su un righello. Va bene, purché sempre nello stesso modo.</p></details>
      <div class="foto3" style="margin-top:8px">${POSE.map(([k, t]) => `<label class="foto-slot" ${e.foto && e.foto[k] ? `data-foto="${esc(e.foto[k])}"` : ""}><span>${t}</span><input type="file" accept="image/*" data-campo="fotoCorpo" data-k="${k}"></label>`).join("")}</div>
      <div class="campo" style="margin-top:8px"><label>Nota</label><input data-campo="corpo" data-k="nota" value="${esc(e.nota || "")}" placeholder="es. cena salata ieri"></div>
    </div>`;
    h += graficoPeso();
    h += tabellaSettimane();
    h += tabellaMisure();
    const conFoto = S.corpo.filter(x => x.foto && Object.keys(x.foto).length).sort((a, b) => (a.data < b.data ? -1 : 1));
    if (conFoto.length >= 1) {
      const a = S.confrontoA || conFoto[0].id, b = S.confrontoB || conFoto[conFoto.length - 1].id;
      const ea = S.corpo.find(x => x.id === a) || conFoto[0], eb = S.corpo.find(x => x.id === b) || conFoto[conFoto.length - 1];
      const opz = sel => conFoto.map(x => `<option value="${x.id}" ${x.id === sel ? "selected" : ""}>${dataBreve(x.data)}</option>`).join("");
      h += `<h2>Confronta le foto</h2><div class="card"><div class="griglia2"><select data-campo="confronto" data-k="A">${opz(ea.id)}</select><select data-campo="confronto" data-k="B">${opz(eb.id)}</select></div>
        ${POSE.map(([k, t]) => (ea.foto[k] || eb.foto[k]) ? `<p class="tenue3" style="margin-top:8px">${t}</p><div class="confronto">${[ea, eb].map(x => x.foto[k] ? `<img data-foto="${esc(x.foto[k])}" alt="${t} ${x.data}">` : `<div class="foto-slot"><span>manca</span></div>`).join("")}</div>` : "").join("")}
        <button class="btn piccolo largo" style="margin-top:10px" data-az="coachFoto" data-a="${ea.id}" data-b="${eb.id}">Chiedi al coach un confronto</button></div>`;
    }
    vista.innerHTML = h;
    riempiFoto(vista);
  }
  function serieSettimanali() {
    const pesi = S.corpo.filter(x => x.peso != null).sort((a, b) => (a.data < b.data ? -1 : 1));
    const per = new Map();
    for (const p of pesi) { const l = M.lunediDi(p.data); if (!per.has(l)) per.set(l, []); per.get(l).push(p.peso); }
    return [...per].map(([l, v]) => ({ l, media: v.reduce((a, b) => a + b, 0) / v.length, n: v.length }));
  }
  function graficoPeso() {
    const pesi = S.corpo.filter(x => x.peso != null).sort((a, b) => (a.data < b.data ? -1 : 1)).slice(-90);
    if (pesi.length < 2) return pesi.length ? `<p class="tenue">Un peso registrato: il grafico appare dal secondo.</p>` : "";
    const t0 = Date.parse(pesi[0].data), t1 = Date.parse(pesi[pesi.length - 1].data) || t0 + 1;
    const vals = pesi.map(p => p.peso), lo = Math.min(...vals) - 0.5, hi = Math.max(...vals) + 0.5;
    const W = 340, H = 150, x = d => 8 + (W - 16) * (Date.parse(d) - t0) / Math.max(1, t1 - t0), y = v => 8 + (H - 24) * (1 - (v - lo) / (hi - lo));
    const media = pesi.map((p, i) => {
      const fin = pesi.filter(q => q.data <= p.data && M.giorni(q.data, p.data) < 7);
      return { d: p.data, v: fin.reduce((a, b) => a + b.peso, 0) / fin.length };
    });
    const pts = pesi.map(p => `<circle cx="${x(p.data).toFixed(1)}" cy="${y(p.peso).toFixed(1)}" r="2.5" fill="var(--tx3)"/>`).join("");
    const linea = media.map((m, i) => `${i ? "L" : "M"}${x(m.d).toFixed(1)},${y(m.v).toFixed(1)}`).join(" ");
    const ult = media[media.length - 1];
    return `<h2>Peso</h2><div class="card grafico"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Andamento del peso">
      <text x="8" y="${H - 2}" font-size="10" fill="var(--tx3)">${dataBreve(pesi[0].data)}</text>
      <text x="${W - 8}" y="${H - 2}" font-size="10" fill="var(--tx3)" text-anchor="end">${dataBreve(pesi[pesi.length - 1].data)}</text>
      <text x="${W - 8}" y="14" font-size="10" fill="var(--tx3)" text-anchor="end">${kg(hi - 0.5)} kg</text>
      ${pts}<path d="${linea}" fill="none" stroke="var(--acc)" stroke-width="2.5"/></svg>
      <p class="tenue3">Punti = pesate; linea = media degli ultimi 7 giorni (${kg(+ult.v.toFixed(1))} kg). Conta la linea, non il singolo giorno.</p></div>`;
  }
  function tabellaSettimane() {
    const s = serieSettimanali().slice(-8);
    if (s.length < 2) return "";
    return `<div class="card"><table><tr><th>Settimana</th><th class="num">Media</th><th class="num">Diff.</th><th class="num">Pesate</th></tr>
      ${s.map((r, i) => `<tr><td>${dataBreve(r.l)}</td><td class="num">${kg(+r.media.toFixed(1))}</td><td class="num">${i ? ((r.media - s[i - 1].media) >= 0 ? "+" : "") + kg(+(r.media - s[i - 1].media).toFixed(1)) : ""}</td><td class="num">${r.n}</td></tr>`).join("")}</table></div>`;
  }
  function tabellaMisure() {
    const r = S.corpo.filter(x => x.misure && Object.values(x.misure).some(v => v != null)).sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 6);
    if (!r.length) return "";
    const usate = MISURE.filter(([k]) => r.some(x => x.misure[k] != null));
    return `<h2>Misure (cm)</h2><div class="card" style="overflow-x:auto"><table><tr><th>Data</th>${usate.map(([k, t]) => `<th class="num">${t.split(" ")[0]}</th>`).join("")}</tr>
      ${r.map(x => `<tr><td>${dataBreve(x.data)}</td>${usate.map(([k]) => `<td class="num">${x.misure[k] != null ? kg(x.misure[k]) : ""}</td>`).join("")}</tr>`).join("")}</table></div>`;
  }
  async function salvaCorpo(d, modifica) {
    const e = S.corpo.find(x => x.id === d) || { id: d, data: d, misure: {}, foto: {} };
    modifica(e);
    await DB.metti("corpo", e);
    S.corpo = S.corpo.filter(x => x.id !== d).concat(e);
    await segnaDrive({});
  }

  // ================= COACH =================
  const CHIP = [
    ["Come si esegue…", () => { const v = S.bozza && S.bozza.ordine.map(i => S.bozza.esercizi[i]).find(x => !x.saltato && x.serie.some(s => !s.ok)); return `Come si esegue bene ${v ? v.nome : "[esercizio]"}? Errori da evitare e come capire il RIR.`; }],
    ["Macchina occupata", () => "La macchina per [esercizio] è occupata: con cosa la sostituisco oggi e con che carico parto?"],
    ["Mi fa male…", () => "Durante [esercizio] sento dolore a [dove], intensità [0-10]/10, tipo [acuto/sordo]. Cosa faccio oggi?"],
    ["Com'è andata la settimana?", () => "Guarda le ultime sedute: cosa sta andando bene, cosa è fermo e cosa cambieresti la prossima settimana?"],
    ["Peso e misure", () => "Analizza l'andamento di peso e misure: sto andando nella direzione giusta per il mio obiettivo? Cosa aggiusto con l'alimentazione?"],
    ["Rivedi il programma", () => "Rivedi il programma dei prossimi blocchi alla luce dei miei dati: cosa cambieresti e perché? Indica modifiche concrete."]
  ];
  function vCoach() {
    let h = `<div class="fila"><h1 class="cresci">Coach</h1>${S.chat.length ? `<button class="btn piccolo" data-az="nuovaChat">Nuova chat</button>` : ""}</div>`;
    if (!chiaveAttiva()) h += `<div class="avviso">Senza chiave puoi comunque usare <b>Manda all'app Gemini</b> (testo + dati copiati). Per le risposte qui dentro: <a href="#" data-az="vai" data-v="assistente">Altro → Assistente</a>.</div>`;
    h += `<div class="chat" id="chat">`;
    if (!S.chat.length) h += `<p class="tenue">Chiedi di esercizi, dolori, alternative, peso, misure e foto. Il coach vede il programma, le ultime sedute e i dati del corpo.</p>`;
    for (const m of S.chat) h += bolla(m);
    if (S.inCorso) h += `<div class="msg model" id="inCorso">${S.inCorso.testo ? md(S.inCorso.testo) : "<span class='tenue'>Sto pensando…</span>"}</div>`;
    h += `</div><div class="compositore"><div class="interno">
      <div class="chips">${CHIP.map(([t], i) => `<button data-az="chip" data-i="${i}">${t}</button>`).join("")}<button data-az="allegaCorpo">+ foto fisico</button></div>
      ${S.allegati.length ? `<div class="allegati">${S.allegati.map((a, i) => `<img data-foto="${esc(a)}" data-az="togliAllegato" data-i="${i}" alt="allegato">`).join("")}</div>` : ""}
      <div class="fila" style="flex-wrap:nowrap;margin-top:6px">
        <label class="btn" style="min-width:48px;padding:0;position:relative" aria-label="Allega foto">📷<input type="file" accept="image/*" data-campo="allegaFoto" style="position:absolute;inset:0;opacity:0"></label>
        <textarea id="domanda" rows="1" placeholder="Scrivi…" style="flex:1">${esc(S.bozzaDomanda || "")}</textarea>
        <button class="btn prim" data-az="invia" ${S.inCorso ? "disabled" : ""}>${chiaveAttiva() ? "Invia" : "Gemini"}</button>
      </div>
      ${chiaveAttiva() ? `<div class="fila" style="justify-content:space-between"><span class="tenue3">${fornitore() === "gemini" ? "Gemini gratuito" : esc(nomeModello(S.imp.modelloOR))}${S.imp.spesaMese && S.imp.spesaMese.mese === oggi().slice(0, 7) ? " · questo mese " + dollari(S.imp.spesaMese.usd) : ""}</span><a href="#" class="tenue3" data-az="mandaApp">Manda all'app Gemini</a></div>` : ""}
    </div></div>`;
    vista.innerHTML = h;
    riempiFoto(vista);
    S.ctxPronto = contesto().catch(() => "");
    const t = $("#domanda"); if (t && t.value) t.style.height = Math.min(140, t.scrollHeight) + "px";
    const c = $("#chat"); if (c) window.scrollTo(0, document.body.scrollHeight);
  }
  function bolla(m) {
    return `<div class="msg ${m.ruolo === "user" ? "user" : "model"}">${(m.foto || []).map(f => `<img data-foto="${esc(f)}" alt="foto">`).join("")}${m.ruolo === "model" ? md(m.testo) : esc(m.testo).replace(/\n/g, "<br>")}${m.errore ? `<div class="avviso errore">${esc(m.errore)}</div>` : ""}${m.nota || m.costo != null ? `<div class="tenue3" style="margin-top:4px">${esc([m.nota, m.costo != null ? dollari(m.costo) : ""].filter(Boolean).join(" · "))}</div>` : ""}</div>`;
  }
  function md(t) {
    const righe = esc(t).split("\n");
    let h = "", lista = null;
    const inl = s => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<i>$2</i>").replace(/`(.+?)`/g, "<code>$1</code>");
    for (const r of righe) {
      const ul = r.match(/^\s*[-*•]\s+(.*)/), ol = r.match(/^\s*\d+[.)]\s+(.*)/), hd = r.match(/^#{1,4}\s+(.*)/);
      if (ul || ol) {
        const tipo = ul ? "ul" : "ol";
        if (lista !== tipo) { if (lista) h += `</${lista}>`; h += `<${tipo}>`; lista = tipo; }
        h += `<li>${inl((ul || ol)[1])}</li>`; continue;
      }
      if (lista) { h += `</${lista}>`; lista = null; }
      if (hd) h += `<h3>${inl(hd[1])}</h3>`;
      else if (r.trim()) h += `<p>${inl(r)}</p>`;
    }
    if (lista) h += `</${lista}>`;
    return h;
  }

  async function caricaSapere() {
    if (S.sapere) return S.sapere;
    try { S.sapere = await (await fetch("sapere.md")).text(); } catch (_) { S.sapere = ""; }
    return S.sapere;
  }
  // Il contesto che il coach vede: conoscenze generali + profilo + dati recenti.
  async function contesto() {
    const d = oggi(), w = M.settimanaDi(P, d);
    const pr = M.prossimaSeduta(P, sto(), d);
    const parti = [];
    parti.push(await caricaSapere());
    if (S.imp.profilo) parti.push("# Profilo dell'utente (privato)\n" + S.imp.profilo);
    let st = `# Situazione al ${d} (${dataBreve(d)})\n`;
    if (P.libera) st += "L'utente segue una scheda propria, non il programma descritto sopra: valgono solo i giorni e gli esercizi qui sotto.\n" + X.testo(K, S.imp.scheda) + "\n";
    else if (w) st += `Settimana ${w.n} di ${P.settimane.length}${w.ciclo ? " (ciclo " + w.ciclo + " da 6 settimane)" : ""}, blocco ${w.blocco}${w.onda ? (w.onda === "F" ? " (settimana di forza: in B panca manubri pesante 4×5-6 per prima)" : " (settimana di ipertrofia: panca 8-10)") : ""}, RIR previsto ${w.rir.join("-")}, range accessori multiarticolari ${w.acc.join("-")}. ${w.nota || ""}\n`;
    st += `Sedute fatte questa settimana: ${pr.fatte.join(", ") || "nessuna"}. Prossima consigliata: ${pr.scelta || "nessuna"}. ${pr.avvisi.join(" ")}\n`;
    if (S.bozza) st += `\n## Seduta in corso (${S.bozza.seduta})\n` + S.bozza.ordine.map(id => {
      const v = S.bozza.esercizi[id];
      const f = v.serie.filter(s => s.ok).map(s => M.fmtSerie({ kg: num(s.kg), rip: num(s.rip), rir: s.rir, drop: (s.drop || []).map(d => ({ kg: num(d.kg), rip: num(d.rip) })) })).join(", ");
      return `- ${v.nome}: piano ${v.ripTarget.join("/")}${v.kgPiano != null ? " @ " + kg(v.kgPiano) + " kg" : ""}; fatto: ${f || "niente"}${v.saltato ? " (saltato)" : ""}`;
    }).join("\n") + "\n";
    else if (w && pr.scelta) {
      const p = M.pianoSeduta(P, pr.scelta, d, sto(), {});
      st += `\n## Piano della prossima seduta (${pr.scelta})\n` + p.esercizi.map(e => `- ${e.def.nome}: ${pianoBreve(e)} — ${e.motivo}`).join("\n") + "\n";
    }
    const recenti = S.sedute.filter(s => M.giorni(s.data, d) <= 28).sort((a, b) => (a.data < b.data ? -1 : 1));
    st += `\n## Sedute delle ultime 4 settimane (formato: kg×ripetizioni (RIR); "20×8+17,5×4" = serie divisa: 8 ripetizioni a 20 kg, poi subito 4 a 17,5 kg per arrivare all'obiettivo)\n` + (recenti.map(s => M.testoSeduta(P, s) + (s.forma === "giu" ? "\n(giornata no)" : s.forma === "rosso" ? "\n(giornata rossa: dormito male, indolenzito o senza energia)" : "")).join("\n\n") || "nessuna") + "\n";
    const pob = M.progressoObiettivi(P, S.sedute, d);
    if (pob.length) st += `\n## Obiettivi di dicembre: stima di oggi (serie migliore delle ultime 3 settimane)\n` + pob.map(r => `- ${r.nome}: obiettivo ${r.obiettivo.tipo === "trazioni" ? r.obiettivo.rip : kg(r.obiettivo.kg) + " × " + r.obiettivo.rip}; oggi ${r.stima == null ? "nessun dato" : r.obiettivo.tipo === "trazioni" ? "circa " + r.stima : "circa " + kg(r.stima) + " × " + r.obiettivo.rip}`).join("\n") + "\n";
    const sett = serieSettimanali().slice(-10);
    if (sett.length) st += `\n## Peso: media settimanale\n` + sett.map(r => `${r.l}: ${r.media.toFixed(1)} kg (${r.n} pesate)`).join("\n") + "\n";
    const mis = S.corpo.filter(x => x.misure && Object.values(x.misure).some(v => v != null)).sort((a, b) => (a.data < b.data ? -1 : 1)).slice(-6);
    if (mis.length) st += `\n## Misure (cm)\n` + mis.map(x => `${x.data}: ` + MISURE.filter(([k]) => x.misure[k] != null).map(([k, t]) => `${t} ${x.misure[k]}`).join(", ")).join("\n") + "\n";
    const note = S.corpo.filter(x => x.nota).slice(-5);
    if (note.length) st += note.map(x => `Nota ${x.data}: ${x.nota}`).join("\n") + "\n";
    const fotoDate = S.corpo.filter(x => x.foto && Object.keys(x.foto).length).map(x => x.data);
    st += `\nFoto del fisico salvate nelle date: ${fotoDate.join(", ") || "nessuna"} (le vedi solo se allegate al messaggio).\n`;
    st += `\n## Programma\nIl motore dell'app calcola i carichi con regole fisse (vedi sopra). Se proponi modifiche al programma, scrivile come elenco di cambi concreti (esercizio, serie, ripetizioni, carico, da quale settimana): l'utente le passerà al Mac per aggiornare programma.js.\n`;
    const n0 = w ? w.n : 1;
    st += (w && w.pct ? "Dalla settimana 17 i carichi di squat e stacco sono percentuali del massimale stimato all'inizio del ciclo; l'app li calcola.\n" : "") + P.settimane.filter(s => s.n >= n0 - 2 && s.n <= n0 + 8).map(s => `Sett. ${s.n} (${s.inizio}) ${s.blocco}${s.onda ? " " + s.onda : ""}: squat ${Array.isArray(s.squat) ? s.squat[0] + "×" + s.squat[1] + " @ " + (s.pct ? Math.round(s.squat[2] * 100) + "%" : P.base.squat + s.squat[2]) : s.squat}, stacco ${Array.isArray(s.stacco) ? s.stacco[0] + "×" + s.stacco[1] + " @ " + (s.pct ? Math.round(s.stacco[2] * 100) + "%" : P.base.stacco + s.stacco[2]) + (s.rdl ? " (rumeno)" : "") : s.stacco}, trazioni ${Array.isArray(s.traz) ? s.traz.join("×") : s.traz}`).join("\n");
    parti.push(st);
    return parti.filter(Boolean).join("\n\n---\n\n");
  }

  async function invia() {
    const ta = $("#domanda");
    const testo = (ta && ta.value.trim()) || "";
    if (!testo && !S.allegati.length) return toast("Scrivi una domanda.");
    if (!chiaveAttiva()) return mandaApp();
    const msg = { id: uid(), ts: Date.now(), ruolo: "user", testo, foto: S.allegati.slice() };
    S.chat.push(msg); await DB.metti("chat", msg);
    S.allegati = []; S.bozzaDomanda = "";
    S.inCorso = { testo: "" }; S.ctrl = new AbortController(); render();
    try {
      const storia = S.chat.slice(-12);
      const messaggi = [];
      for (let i = 0; i < storia.length; i++) {
        const m = storia[i];
        const ultimo = i === storia.length - 1;
        const immagini = [];
        if (ultimo) for (const f of m.foto || []) { const r = await DB.prendi("foto", f); if (r) immagini.push(r.blob); }
        messaggi.push({ ruolo: m.ruolo, testo: m.testo + (!ultimo && m.foto && m.foto.length ? `\n[${m.foto.length} foto allegate a questo messaggio]` : ""), immagini });
      }
      const sistema = await contesto();
      const onTesto = t => { S.inCorso.testo = t; const el = $("#inCorso"); if (el) { el.innerHTML = md(t); } };
      const conOR = () => A.invia({ fornitore: "openrouter", chiave: S.imp.chiaveOR, modello: S.imp.modelloOR || IMP0.modelloOR, sistema, messaggi, signal: S.ctrl.signal, onTesto });
      let esito, nota = "";
      if (fornitore() === "gemini") {
        try { esito = await A.invia({ fornitore: "gemini", chiave: S.imp.chiave, modello: S.imp.modello || IMP0.modello, sistema, messaggi, signal: S.ctrl.signal, onTesto }); }
        catch (e) {
          // Gemini gratuito che non risponde: se c'è anche la chiave OpenRouter, la domanda passa lì
          if (e.name === "AbortError" || !S.imp.chiaveOR || e.parziale) throw e;
          S.inCorso.testo = ""; onTesto("");
          esito = await conOR(); nota = "Gemini non rispondeva: risposta da OpenRouter.";
        }
      } else esito = await conOR();
      if (esito.costo != null) {
        const mese = oggi().slice(0, 7);
        const sp = S.imp.spesaMese && S.imp.spesaMese.mese === mese ? S.imp.spesaMese : { mese, usd: 0, n: 0 };
        S.imp.spesaMese = { mese, usd: sp.usd + esito.costo, n: sp.n + 1 }; await salvaImp();
      }
      const r = { id: uid(), ts: Date.now(), ruolo: "model", testo: esito.testo, costo: esito.costo, nota };
      S.chat.push(r); await DB.metti("chat", r);
    } catch (e) {
      const r = { id: uid(), ts: Date.now(), ruolo: "model", testo: S.inCorso.testo || "", errore: e.name === "AbortError" ? "Interrotto." : (e.message || String(e)) + (navigator.onLine ? "" : " (sei offline)") };
      S.chat.push(r); await DB.metti("chat", r);
    }
    S.inCorso = null; render();
  }
  async function mandaApp() {
    const ta = $("#domanda");
    const domanda = (ta && ta.value.trim()) || "";
    const ctx = await (S.ctxPronto || contesto());
    const testo = `${ctx}\n\n---\n\n# Domanda\n${domanda || "(scrivi qui la domanda)"}\n\nRispondi in italiano, breve e pratico.`;
    const files = [];
    for (const f of S.allegati) { const r = await DB.prendi("foto", f); if (r) files.push(new File([r.blob], `foto-${f}.jpg`, { type: "image/jpeg" })); }
    try {
      if (files.length && navigator.canShare && navigator.canShare({ files })) {
        // con dei file Android scarta il testo: lo metto negli appunti e condivido le foto
        try { await navigator.clipboard.writeText(testo); } catch (_) {}
        toast("Testo copiato: nell'app Gemini incollalo insieme alle foto.", 4000);
        await navigator.share({ files });
        return;
      }
      if (navigator.share) { await navigator.share({ text: testo }); return; }
    } catch (e) { if (e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(testo); toast("Copiato: incollalo nell'app Gemini."); } catch (_) { toast("Condivisione non disponibile."); }
  }

  // ================= ALTRO =================
  function vAltro() {
    vista.innerHTML = `<h1>Altro</h1>
      ${P.libera ? `<button class="btn prim largo" style="margin-bottom:8px" data-az="vai" data-v="scheda">Scheda: modifica, nuova, condividi</button>` : ""}<div class="card"><b>Backup completo</b><p class="tenue" style="font-size:14px">Il backup crea un file con tutto, anche foto e chat (l'invio automatico a Drive non le manda): salvalo ${P.libera ? "nella tua cartella su Drive" : "su Drive in Assistenti/Palestra/Registro"}. Serve per passare a un telefono nuovo.
      ${S.imp.ultimoBackup ? `Ultimo: ${dataBreve(S.imp.ultimoBackup)}.` : "Mai fatto."}</p>
      <div class="fila"><button class="btn prim cresci" data-az="esporta">Esporta</button><button class="btn cresci" data-az="esporta" data-v="file">Scarica file</button><label class="btn cresci" style="position:relative">Importa<input type="file" accept=".json,.txt,application/json,text/plain" data-campo="importa" style="position:absolute;inset:0;opacity:0"></label></div></div>
      <button class="btn largo" style="margin-top:8px" data-az="vai" data-v="storico">Storico sedute (${S.sedute.filter(s => !s.iniziale).length})</button>
      ${P.libera ? "" : `<button class="btn largo" style="margin-top:8px" data-az="vai" data-v="scheda">Schede: usane una tua o preparala per altri</button>`}
      ${P.libera || primoAvvio() ? "" : `<button class="btn largo" style="margin-top:8px" data-az="vai" data-v="partenza">Carichi di partenza</button>`}
      <button class="btn largo" style="margin-top:8px" data-az="vai" data-v="drive">Invio automatico a Drive${S.imp.driveUrl ? " ✓" : ""}</button>
      <button class="btn largo" style="margin-top:8px" data-az="vai" data-v="assistente">Assistente (OpenRouter o Gemini)</button>
      <div class="card"><b>Palestra nuova</b><p class="tenue" style="font-size:14px">Cambi palestra (es. Melbourne)? Macchine e cavi pesano diverso da una palestra all'altra: da oggi l'app te ne fa ritrovare il carico. Bilancieri e manubri restano. Lo storico non si cancella.${S.imp.nuovaPalestra ? ` Ultimo cambio: ${dataBreve(S.imp.nuovaPalestra)}.` : ""}</p>
      <div class="fila"><button class="btn cresci" data-az="palestra">Sono in una palestra nuova</button>${S.imp.nuovaPalestra ? `<button class="btn piccolo" data-az="palestra" data-v="annulla">Annulla</button>` : ""}</div></div>
      <button class="btn largo" style="margin-top:8px" data-az="vai" data-v="aiuto">Niente distrazioni: blocca l'app sullo schermo</button>
      <div class="card"><b>Tema</b><div class="fila" style="margin-top:8px">${[["auto", "Automatico"], ["scuro", "Scuro"], ["chiaro", "Chiaro"]].map(([k, t]) => `<button class="btn piccolo cresci ${S.imp.tema === k ? "prim" : ""}" data-az="tema" data-v="${k}">${t}</button>`).join("")}</div></div>
      <p class="tenue3">Programma versione ${esc(P.versione)} · i dati restano sul telefono, tranne: sedute e misure sul tuo Drive (se collegato), i messaggi al coach (a OpenRouter o Google) e i backup che condividi tu.</p>`;
  }
  function vStorico() {
    const s = [...S.sedute].filter(x => !x.iniziale).sort((a, b) => (a.data < b.data ? 1 : -1));
    vista.innerHTML = `<p><a href="#" data-az="vai" data-v="altro">← Altro</a></p><h1>Storico sedute</h1>` + (s.length ? s.map(x => `<div class="card"><pre class="testo" style="margin:0">${esc(M.testoSeduta(P, x))}</pre>
      <div class="fila" style="margin-top:8px"><button class="btn piccolo" data-az="modificaSed" data-id="${esc(x.id)}">Modifica</button><button class="btn piccolo" data-az="eliminaSed" data-id="${esc(x.id)}">Elimina</button></div></div>`).join("") : "<p class='tenue'>Ancora nessuna seduta.</p>");
  }
  function modificaSeduta(id) {
    const s = S.sedute.find(x => x.id === id);
    if (!s) return;
    if (S.bozza && !confirm("C'è una seduta in corso: la sostituisco?")) return;
    const b = { id: s.id, data: s.data, sett: s.sett, seduta: s.seduta, conD: s.conD, dueSedute: s.dueSedute, forma: s.forma || "ok", inizio: Date.now(), nota: s.nota || "", ordine: [], esercizi: {}, riscaldamento: (P.sedute[s.seduta] || {}).riscaldamento || "", nome: s.nomeSeduta || (P.sedute[s.seduta] || {}).nome || s.seduta, nomeSeduta: s.nomeSeduta, modifica: true, durataMin: s.durataMin };
    for (const [eid, e] of Object.entries(s.esercizi)) {
      const d = defDi(eid);
      b.ordine.push(eid);
      b.esercizi[eid] = { id: eid, n: d ? d.n : "", nome: e.nome || (d && d.nome) || eid, tipo: d ? d.tipo : "accessorio", inc: d && d.inc || 2.5, perLato: !!(d && d.perLato), dischiMacchina: !!(d && d.dischiMacchina), nota: d && d.nota || "", motivo: "", rir: null, range: e.range, ripTarget: e.ripTarget || e.serie.map(x => x.rip), kgPiano: e.kgPiano, mostraKg: e.serie.some(x => x.kg), alPostoDi: e.alPostoDi || null, deload: e.deload, test: !!e.test, ultima: "", serie: e.serie.map(x => Object.assign({ ok: true }, x, x.drop ? { drop: x.drop.map(d => Object.assign({}, d)) } : {})), tecnica: !!e.tecnica, dolore: !!e.dolore, saltato: !!e.saltato, notaUtente: e.nota || "" };
    }
    S.bozza = b; salvaBozza(); vai("oggi");
  }

  // ================= SCHEDA PROPRIA =================
  // Si incolla il testo, l'app lo legge (scheda.js), si controlla riga per riga e si salva in imp.scheda.
  const ESEMPIO = "Giorno A\nSquat 3x8 40kg\nPanca manubri 3x8-10 14kg\nLat machine 3x12 35kg\n\nGiorno B\nStacco rumeno 3x8 40kg\nMilitary press manubri 3x10 8kg\nPlank 3x30 sec";
  const PULS_PDF = (cls, t) => `<label class="btn ${cls} largo" style="position:relative">${t}<input type="file" accept="application/pdf,.pdf" data-campo="schedaPdf" aria-label="${t}" style="position:absolute;inset:0;opacity:0"></label>`;
  // Chrome avvisa quando l'app si può installare: il pulsante evita di cercare nel menu
  const cartaInstalla = () => S.installa ? `<div class="card"><b>Tienila sul telefono</b><p class="tenue" style="font-size:14px">Si apre come un'app, anche senza rete.</p><button class="btn largo" data-az="installa">Installa l'app</button></div>` : "";
  function vBenvenuto() {
    vista.innerHTML = `<h1>Benvenuto in Work-out</h1><p class="tenue">Carica la scheda e sei pronto.</p>
      <div class="card"><b>La tua scheda</b><p class="tenue" style="font-size:14px">Esercizi, serie e ripetizioni si compilano da soli.</p>
      ${PULS_PDF("prim", "Carica il PDF")}
      <button class="btn largo" style="margin-top:8px" data-az="vai" data-v="scheda">Altri modi: testo, link o esercizi a scelta</button></div>
      ${cartaInstalla()}
      <div class="card"><b>Dove finiscono gli allenamenti</b><p class="tenue" style="font-size:14px">Si salvano da soli sul telefono. A fine allenamento tocchi <b>Salva su Google Drive</b> e scegli la tua cartella.</p></div>
      <div class="card"><b>Hai già usato Work-out?</b><p class="tenue" style="font-size:14px">Riprendi tutto dall'ultimo file salvato su Drive.</p>
      <label class="btn largo" style="position:relative">Riprendi da un file<input type="file" accept=".json,.txt,application/json,text/plain" data-campo="importa" style="position:absolute;inset:0;opacity:0"></label></div>`;
  }
  // link con la scheda dentro (#s=...): si vede l'anteprima, niente cambia finché non si salva
  async function apriLink(testo) {
    const r = await X.daLink(K, testo);
    if (!r) { toast("Il link della scheda è incompleto: fattelo rimandare.", 5000); return false; }
    chiudiEditor(); Object.assign(S, { schedaLetta: r, schedaNuova: true, riepilogo: null }); vai("scheda"); return true;
  }
  // il lettore di PDF pesa 1,8 MB: si scarica solo quando serve
  async function leggiPdf(file) {
    toast("Leggo il PDF…");
    try {
      const L = await import("./pdf/pdf.min.mjs");
      L.GlobalWorkerOptions.workerSrc = "./pdf/pdf.worker.min.mjs";
      const doc = await L.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
      const pagine = [];
      for (let i = 1; i <= Math.min(doc.numPages, 20); i++) {
        const p = await doc.getPage(i), H = p.getViewport({ scale: 1 }).height;
        pagine.push((await p.getTextContent()).items.filter(x => x.str).map(x => ({ s: x.str, x: x.transform[4], y: H - x.transform[5], w: x.width, h: Math.abs(x.transform[3]) })));
      }
      doc.destroy();
      const t = X.daPdf(pagine), r = X.analizza(K, t);
      chiudiEditor(); S.schedaTesto = t; S.schedaNuova = true; S.schedaLetta = r.giorni.length ? r : null;
      vai("scheda");
      if (!r.giorni.length) toast(t ? "Non riconosco gli esercizi: sistema il testo e tocca Leggi." : "Il PDF è un'immagine: copia il testo con Google Lens e incollalo qui.", 6000);
    } catch (e) { toast(navigator.onLine === false ? "Per leggere il PDF serve la rete la prima volta." : "Non riesco ad aprire il PDF: incolla il testo.", 5000); }
  }
  async function condividiScheda(scheda) {
    const url = location.origin + location.pathname + "#s=" + await X.inLink(scheda);
    try { if (navigator.share) return await navigator.share({ title: "Scheda Work-out", url }); await navigator.clipboard.writeText(url); toast("Link copiato."); }
    catch (e) { if (e.name !== "AbortError") toast("Non riesco a condividere il link."); }
  }
  function vScheda() {
    const r = S.schedaLetta;
    let h = `<p><a href="#" data-az="${r ? "chiudiEditor" : "vai"}" data-v="${primoAvvio() ? "oggi" : "altro"}">← ${r ? "Annulla" : "Indietro"}</a></p><h1>${r || P.libera ? "La tua scheda" : "Schede"}</h1>`;
    if (r) { vista.innerHTML = h + editorScheda(r); return; }
    const t = S.schedaTesto != null ? S.schedaTesto : S.imp.scheda ? X.testo(K, S.imp.scheda) : "";
    if (!P.libera && !primoAvvio()) h += `<p class="tenue" style="font-size:14px">Puoi preparare una scheda per un'altra persona e mandarla con un link: il tuo programma resta com'è finché non tocchi «Salva e usa».</p>`;
    if (S.imp.scheda) h += `<button class="btn prim largo" data-az="modificaScheda">Modifica esercizi (a mano o con l'AI)</button><div style="height:8px"></div>`;
    h += PULS_PDF(S.imp.scheda ? "" : "prim", S.imp.scheda ? "Carica una nuova scheda (PDF)" : "Carica il PDF");
    h += `<button class="btn largo" style="margin-top:8px" data-az="schedaVuota">Creane una scegliendo gli esercizi</button>
      ${S.imp.scheda ? `<button class="btn largo" style="margin-top:8px" data-az="condividiScheda">Condividi questa scheda con un link</button>` : ""}
      <details class="card" ${S.imp.scheda ? "" : "open"}><summary>Testo o link</summary><p class="tenue" style="font-size:14px">Una riga per esercizio, con serie x ripetizioni e, se lo sai, il peso. Una riga vuota o "Giorno B" separa i giorni (massimo 7). Se è su carta, copia il testo con Google Lens. Va bene anche un link ricevuto.</p>
        <textarea data-campo="schedaTesto" id="schedaTesto" style="min-height:220px" placeholder="${esc(ESEMPIO)}">${esc(t)}</textarea>
        <button class="btn largo" style="margin-top:8px" data-az="leggiScheda">Leggi la scheda</button></details>
      ${S.imp.scheda && !S.imp.nuovoUtente ? `<button class="btn piccolo" style="margin-top:14px" data-az="programmaIncluso">Torna al programma incluso</button>` : ""}`;
    vista.innerHTML = h;
  }
  function editorScheda(r) {
    const dubbi = r.giorni.reduce((a, g) => a + g.esercizi.filter(x => !x.certo).length, 0);
    const azioni = `<button class="btn prim largo" data-az="salvaScheda">Salva e usa questa scheda</button>
      <button class="btn largo" style="margin-top:8px" data-az="mandaScheda">Manda come link, senza usarla qui</button>`;
    let h = azioni + `<p class="tenue" style="font-size:14px;margin-top:10px">Il peso vale per la prima volta: dopo l'app parte da quello che hai fatto. Vuoto = te lo chiede in palestra.</p>`;
    if (S.schedaDiff) {
      const d = S.schedaDiff, li = (t, l) => l.length ? `<b>${t}</b><br>${l.map(esc).join("<br>")}<br>` : "";
      h += `<div class="avviso">${d.tolti.length || d.aggiunti.length ? li("Tolti o cambiati", d.tolti) + li("Nuovi", d.aggiunti) : "L'AI non ha cambiato niente: prova a scrivere la richiesta in un altro modo."}${S.schedaPrima ? `<button class="btn piccolo" style="margin-top:6px" data-az="annullaAI">Annulla la modifica dell'AI</button>` : ""}</div>`;
    }
    h += `<div class="card"><b>Modifica con l'AI</b>${chiaveAttiva() ? `<textarea id="richiestaAI" data-campo="richiestaAI" style="min-height:64px;margin-top:8px" placeholder="es. togli la leg press e metti un esercizio per i glutei; nel giorno 2 passa tutto a 4 serie">${esc(S.richiestaAI || "")}</textarea>
      <button class="btn largo" style="margin-top:8px" data-az="chiediAI" ${S.aiInCorso ? "disabled" : ""}>${S.aiInCorso ? "Ci sto lavorando…" : "Proponi la modifica"}</button>`
      : `<p class="tenue" style="font-size:14px">Serve una chiave AI su questo telefono (<a href="#" data-az="vai" data-v="assistente">Assistente</a>). Senza, modifica qui sotto, oppure fatti mandare la scheda aggiornata con un link.</p>`}</div>`;
    if (r.riscaldamento || r.scadenza) h += `<p class="tenue" style="font-size:14px">${[r.riscaldamento ? "Riscaldamento: " + esc(r.riscaldamento) : "", r.scadenza ? "Scade il " + X.dataLunga(r.scadenza) : ""].filter(Boolean).join(" · ")}</p>`;
    if (dubbi) h += `<div class="avviso">${dubbi === 1 ? "Un esercizio" : dubbi + " esercizi"} da controllare, segnati con ⚠.</div>`;
    if (r.saltate.length) h += `<div class="avviso errore">Righe non lette: ${r.saltate.map(x => "«" + esc(x) + "»").join(", ")}. Se sono esercizi, aggiungili sotto.</div>`;
    r.giorni.forEach((g, i) => {
      h += `<div class="card"><div class="fila" style="flex-wrap:nowrap"><b style="font-size:20px">${X.LETTERE[i]}</b><input data-campo="giornoNome" data-g="${i}" value="${esc(g.nome)}" placeholder="Nome del giorno" aria-label="Nome del giorno ${X.LETTERE[i]}">${g.esercizi.length ? "" : `<button class="btn piccolo" data-az="togliGiorno" data-g="${i}" aria-label="Togli il giorno">✕</button>`}</div>`;
      g.esercizi.forEach((x, j) => {
        const d = `data-campo="riga" data-g="${i}" data-j="${j}"`, b = `data-g="${i}" data-j="${j}"`;
        const altri = x.opzioni.map(k => K.tutti().find(e => e.chiave === k)).filter(Boolean);
        h += `<div style="border-top:1px solid var(--riga);margin-top:12px;padding-top:10px"><div class="fila" style="flex-wrap:nowrap;margin-bottom:4px"><div class="tenue3 cresci">${x.certo ? "" : "⚠ "}${esc(x.testo)}${x.nota ? ` <span style="color:var(--tx2)">· ${esc(x.nota)}</span>` : ""}</div>
          ${j ? `<button class="btn piccolo" data-az="suRiga" ${b} aria-label="Sposta su ${esc(x.nome)}">↑</button>` : ""}<button class="btn piccolo" data-az="togliRiga" ${b} aria-label="Togli ${esc(x.nome)}">✕</button></div>
          <select ${d} data-k="chiave" aria-label="Esercizio">${altri.map(e => `<option value="${esc(e.chiave)}" ${e.chiave === x.chiave ? "selected" : ""}>${esc(e.nome)}</option>`).join("")}<option value="" ${x.chiave ? "" : "selected"}>«${esc(x.mio || x.nome)}» (nome mio)</option></select>
          <div class="griglia3"><label>Serie<input ${d} data-k="serie" inputmode="numeric" value="${x.serie}"></label><label>Ripetizioni<input ${d} data-k="range" value="${x.range[0] === x.range[1] ? x.range[0] : x.range.join("-")}"></label><label>Peso kg<input ${d} data-k="kg" inputmode="decimal" value="${x.kg == null ? "" : kg(x.kg)}" placeholder="?"></label></div></div>`;
      });
      if (S.aggiungi === i) h += `<div style="border-top:1px solid var(--riga);margin-top:12px;padding-top:10px"><input id="cercaSch" value="${esc(S.cercaSch || "")}" placeholder="Cerca: nome, muscolo o attrezzo" autocomplete="off" aria-label="Cerca un esercizio">
        <div class="rir pront" style="flex-wrap:wrap;margin-top:6px">${["petto", "schiena", "spalle", "bicipiti", "tricipiti", "gambe", "glutei", "addome"].map(q => `<button class="${S.cercaSch === q ? "si" : ""}" data-az="chipSch" data-q="${q}">${q}</button>`).join("")}</div>
        <div id="risSch" style="max-height:50vh;overflow-y:auto">${rosaEsercizi()}</div><button class="btn piccolo largo" style="margin-top:8px" data-az="aggiungiEs" data-g="${i}">Chiudi</button></div>`;
      else if (g.esercizi.length < 30) h += `<button class="btn largo" style="margin-top:12px" data-az="aggiungiEs" data-g="${i}">+ Aggiungi esercizio</button>`;
      h += `</div>`;
    });
    if (r.giorni.length < X.LETTERE.length) h += `<button class="btn largo" style="margin:8px 0 14px" data-az="aggiungiGiorno">+ Aggiungi un giorno</button>`;
    return h + azioni;
  }
  // la rosa: tutto il catalogo, filtrato da quello che si scrive
  function rosaEsercizi() {
    const q = (S.cercaSch || "").trim(), l = (q ? K.cerca(q).risultati : K.tutti().slice().sort((a, b) => a.nome.localeCompare(b.nome)));
    return l.map(e => `<button class="btn piccolo largo" style="margin-top:6px;justify-content:flex-start;text-align:left;min-height:48px" data-az="scegliSch" data-k="${esc(e.chiave)}"><span><b>${esc(e.nome)}</b><br><small>${esc(e.primari.map(m => K.MUSCOLI[m][0]).join(", "))}</small></span></button>`).join("")
      + (q ? `<button class="btn piccolo largo" style="margin-top:8px" data-az="scegliSch" data-k="">Usa «${esc(q)}» come esercizio nuovo</button>` : "");
  }
  function chiudiEditor() { Object.assign(S, { schedaLetta: null, schedaTesto: null, schedaNuova: false, schedaDiff: null, schedaPrima: null, aggiungi: null, cercaSch: "", richiestaAI: "" }); }
  const pulita = r => ({ scadenza: r.scadenza, riscaldamento: r.riscaldamento, giorni: r.giorni.filter(g => g.esercizi.length).map(g => ({ nome: g.nome, esercizi: g.esercizi.map(({ nome, chiave, serie, range, kg, perLato, nota }) => ({ nome, chiave, serie, range, kg, perLato, nota })) })) });
  async function chiediAI() {
    const q = ($("#richiestaAI").value || "").trim(), prima = S.schedaLetta;
    if (!q) return toast("Scrivi cosa vuoi cambiare.");
    if (S.aiInCorso) return;
    S.richiestaAI = q; S.aiInCorso = true; render();
    try {
      const gem = fornitore() === "gemini";
      const e = await A.invia({ fornitore: fornitore(), chiave: chiaveAttiva(), modello: gem ? S.imp.modello || IMP0.modello : S.imp.modelloOR || IMP0.modelloOR, sistema: X.istruzioniAI(K), messaggi: [{ ruolo: "user", testo: `Scheda:\n${X.testo(K, prima)}\n\nRichiesta: ${q}` }] });
      if (e.costo != null) { const mese = oggi().slice(0, 7), sp = S.imp.spesaMese && S.imp.spesaMese.mese === mese ? S.imp.spesaMese : { mese, usd: 0, n: 0 }; S.imp.spesaMese = { mese, usd: sp.usd + e.costo, n: sp.n + 1 }; await salvaImp(); }
      // se nel frattempo l'editor è stato chiuso o cambiato, la risposta non lo sovrascrive
      if (S.schedaLetta !== prima) return;
      const r = X.daAI(K, e.testo, prima);
      if (!r || e.fine === "length") toast("L'AI non ha risposto con una scheda completa: riprova o modifica a mano.", 5000);
      else Object.assign(S, { schedaPrima: prima, schedaLetta: r, schedaDiff: X.differenze(prima, r), richiestaAI: "", aggiungi: null });
    } catch (e) { toast(e.message || String(e), 6000); }
    finally { S.aiInCorso = false; if (S.vista === "scheda") { render(); window.scrollTo(0, 0); } }
  }
  async function leggiScheda() {
    const t = $("#schedaTesto").value;
    if (/#s=/.test(t)) return apriLink(t);
    S.schedaTesto = t;
    const r = X.analizza(K, t);
    if (!r.giorni.length) return toast("Non trovo esercizi: scrivi almeno una riga come «Squat 3x8 40kg».", 4000);
    S.schedaLetta = r; render(); window.scrollTo(0, 0);
  }
  async function salvaScheda() {
    if (S.bozza) return toast("Prima chiudi la seduta in corso.");
    const r = S.schedaLetta;
    if (!r || !r.giorni.some(g => g.esercizi.length)) return toast("La scheda è vuota: aggiungi almeno un esercizio.");
    if (!S.imp.scheda && !primoAvvio() && !confirm("La tua scheda prende il posto del programma incluso. Le sedute fatte restano e puoi tornare indietro da Altro. Confermi?")) return;
    // scheda nuova: si riparte dal primo giorno; una correzione invece non sposta la rotazione
    S.imp.scheda = { creata: (!S.schedaNuova && S.imp.scheda && S.imp.scheda.creata) || oggi(), ...pulita(r) };
    await salvaImp(); attivaProgramma();
    chiudiEditor();
    toast("Scheda salvata ✓"); vai("oggi"); precaricaFoto();
  }

  // Carichi di partenza: diventano una seduta "iniziale" per lettera, datata prima della settimana 7.
  function vPartenza() {
    if (P.libera || primoAvvio()) return vScheda();
    let h = `<p><a href="#" data-az="vai" data-v="altro">← Altro</a></p><h1>Carichi di partenza</h1>
      <p class="tenue" style="font-size:14px">L'ultima volta che hai fatto ogni esercizio (dal taccuino): carico e ripetizioni per serie, es. <code>20</code> e <code>8 8 7</code>. RIR facoltativo (dell'ultima serie). Lascia vuoto ciò che non sai: te lo chiederà in palestra.</p>`;
    for (const l of ["A", "B", "C", "D"]) {
      const ini = S.sedute.find(s => s.iniziale && s.seduta === l);
      h += `<h2>${l} · ${esc(P.sedute[l].nome)}</h2><div class="card">`;
      for (const e of P.sedute[l].esercizi) {
        if (e.tipo === "salti" || e.tipo === "corpo" || e.legatoA || (e.fino && e.fino < 7)) continue;
        const v = ini && ini.esercizi[e.id];
        const s = v ? v.serie : [];
        h += `<div style="margin:6px 0 10px"><div style="font-size:14px;font-weight:600">${esc(e.nome)} <span class="tenue3">${e.tipo === "bilanciere" ? "" : e.range ? e.serie + "×" + e.range.join("-") : ""}</span></div>
          <div class="fila" style="flex-wrap:nowrap">${e.tipo === "trazioni" ? "" : `<input inputmode="decimal" placeholder="kg" style="max-width:80px" data-p="${e.id}" data-c="kg" value="${s[0] && s[0].kg != null ? kg(s[0].kg) : ""}">`}
          <input placeholder="ripetizioni per serie" data-p="${e.id}" data-c="rip" value="${s.map(x => x.rip).join(" ")}">
          <input inputmode="numeric" placeholder="RIR" style="max-width:62px" data-p="${e.id}" data-c="rir" value="${s.length && s[s.length - 1].rir != null ? s[s.length - 1].rir : ""}"></div></div>`;
      }
      h += `</div>`;
    }
    h += `<button class="btn prim largo" data-az="salvaPartenza">Salva carichi di partenza</button>`;
    vista.innerHTML = h;
  }
  async function salvaPartenza() {
    for (const l of ["A", "B", "C", "D"]) {
      const rec = { id: "iniziale-" + l, data: "2026-10-02", sett: 5, seduta: l, iniziale: true, esercizi: {} };
      for (const e of P.sedute[l].esercizi) {
        const val = c => { const el = document.querySelector(`[data-p="${e.id}"][data-c="${c}"]`); return el ? el.value.trim() : ""; };
        const rip = val("rip").split(/[\s,;/]+/).map(num).filter(x => x != null);
        if (!rip.length) continue;
        const k = num(val("kg")), rir = num(val("rir"));
        rec.esercizi[e.id] = { nome: e.nome, range: e.range ? e.range.slice() : null, ripTarget: rip.slice(), serie: rip.map((r, i) => ({ kg: e.tipo === "trazioni" ? null : k, rip: r, rir: i === rip.length - 1 ? rir : null })) };
      }
      if (Object.keys(rec.esercizi).length) { await DB.metti("sedute", rec); S.sedute = S.sedute.filter(s => s.id !== rec.id).concat(rec); await segnaDrive({}); }
      else { await DB.togli("sedute", rec.id); S.sedute = S.sedute.filter(s => s.id !== rec.id); }
    }
    toast("Salvati. I carichi previsti partono da qui."); vai("oggi");
  }

  function vAndamento() {
    vista.innerHTML = globalThis.Andamento.html(globalThis.Andamento.calcola(P, M, S.sedute, S.corpo, oggi()));
  }
  // tocco o passaggio del mouse su un grafico: crocino sul punto più vicino e valore in un fumetto
  function suGrafico(ev) {
    const box = ev.target.closest && ev.target.closest(".graf-box");
    for (const b of document.querySelectorAll(".graf-box.attivo")) if (b !== box) { b.classList.remove("attivo"); b.querySelector(".suggerimento").hidden = true; for (const c of b.querySelectorAll(".croce,.croce-p")) c.setAttribute("visibility", "hidden"); }
    if (!box) return;
    const pts = JSON.parse(box.dataset.punti), svg = box.querySelector("svg"), r = svg.getBoundingClientRect();
    const fx = (ev.clientX - r.left) / r.width;
    let best = pts[0];
    for (const p of pts) if (Math.abs(p[0] - fx) < Math.abs(best[0] - fx)) best = p;
    const W = svg.viewBox.baseVal.width, x = best[0] * W;
    const cr = box.querySelector(".croce"), cp = box.querySelector(".croce-p");
    cr.setAttribute("x1", x); cr.setAttribute("x2", x); cr.setAttribute("visibility", "visible");
    cp.setAttribute("cx", x); cp.setAttribute("cy", best[1]); cp.setAttribute("visibility", "visible");
    const tip = box.querySelector(".suggerimento");
    tip.textContent = best[2]; tip.hidden = false;
    const sx = best[0] * r.width;
    tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, sx - tip.offsetWidth / 2)) + "px";
    box.classList.add("attivo");
  }
  document.addEventListener("pointermove", ev => { if (ev.pointerType === "mouse") suGrafico(ev); });
  document.addEventListener("pointerdown", suGrafico);
  function vDrive() {
    const ok = !!S.imp.driveUrl;
    vista.innerHTML = `<p><a href="#" data-az="vai" data-v="altro">← Altro</a></p><h1>Invio a Drive</h1>
      <div class="card"><b>Come funziona</b><p class="tenue" style="font-size:14px">A ogni <b>Fine seduta</b> l'app manda la seduta a un piccolo script Google che gira con il tuo account. Lui scrive in <b>Assistenti/Palestra/Registro</b>: un file di testo per seduta, il foglio Google <b>Registro Work-out</b> (sedute, serie, corpo) e <b>work-out-dati.json</b> per il coach sul Mac. Foto, chat e chiavi non partono.</p>
      <p class="tenue" style="font-size:14px">Da preparare una volta sola, 5 minuti dal computer: <a href="drive/istruzioni.html" target="_blank" rel="noopener">istruzioni passo passo</a>.</p></div>
      <div class="card"><b>Indirizzo dello script</b><p class="tenue3">Finisce con /exec. Resta solo su questo telefono, non entra nei backup.</p>
      <input data-campo="driveUrl" value="${esc(S.imp.driveUrl || "")}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off">
      ${ok ? "" : `<button class="btn prim largo" style="margin-top:8px" data-az="driveCollega">Collega</button>`}
      <p class="tenue3" id="statoDrive" style="margin-top:8px">${ok ? testoDrive() : ""}</p>
      ${ok ? `<div class="fila" style="margin-top:6px"><button class="btn cresci" data-az="driveTutto">Carica tutte le sedute</button>${S.imp.driveFoglio ? `<a class="btn cresci" href="${esc(S.imp.driveFoglio)}" target="_blank" rel="noopener">Apri il foglio</a>` : ""}</div>
      <button class="btn piccolo" style="margin-top:8px" data-az="driveScollega">Scollega</button>` : ""}</div>`;
  }
  const nomeModello = id => ((A.MODELLI_OR.find(m => m[0] === id) || [id, id])[1].split(" · ")[0]);
  const dollari = u => (u < 0.01 ? "$" + u.toFixed(4) : "$" + u.toFixed(3));
  function vImpAssistente() {
    const f = fornitore();
    const sp = S.imp.spesaMese && S.imp.spesaMese.mese === oggi().slice(0, 7) ? S.imp.spesaMese : null;
    vista.innerHTML = `<p><a href="#" data-az="vai" data-v="altro">← Altro</a></p><h1>Assistente</h1>
      <div class="card"><b>Chi risponde nel Coach</b>
      <div class="fila" style="margin-top:8px"><button class="btn piccolo ${f === "openrouter" ? "prim" : ""}" data-az="fornitore" data-v="openrouter">OpenRouter (DeepSeek)</button><button class="btn piccolo ${f === "gemini" ? "prim" : ""}" data-az="fornitore" data-v="gemini">Gemini gratuito</button></div>
      <p class="tenue3">Se scegli Gemini e c'è anche la chiave OpenRouter, quando Gemini non risponde la domanda passa da sola a OpenRouter.</p></div>
      <div class="card"><b>Chiave OpenRouter (a consumo, consigliata)</b>
      <ol style="font-size:14px;padding-left:20px"><li>Apri <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener">openrouter.ai/settings/keys</a> → "Create key".</li><li>Nome "Work-out", <b>limite di credito 2 $</b>: se la chiave finisse in mani sbagliate, non può spendere di più.</li><li>Copiala e incollala qui sotto.</li></ol>
      <p class="tenue3">Costo con DeepSeek v4.1 Flash: circa 1 centesimo la prima domanda di una chat (il coach rilegge ogni volta manuale, profilo e sedute), 0,1-0,2 centesimi le successive. Legge anche le foto. La chiave resta solo su questo telefono e non entra nei backup.</p>
      <input type="password" autocomplete="off" data-campo="imp" data-k="chiaveOR" value="${esc(S.imp.chiaveOR)}" placeholder="sk-or-…">
      <label class="etich" style="margin-top:10px">Modello</label>
      <div class="fila">${A.MODELLI_OR.map(([id, t]) => `<button class="btn piccolo ${S.imp.modelloOR === id ? "prim" : ""}" style="text-align:left" data-az="modelloOR" data-v="${esc(id)}">${esc(t)}</button>`).join("")}</div>
      <input style="margin-top:6px" data-campo="imp" data-k="modelloOR" value="${esc(S.imp.modelloOR)}" aria-label="Modello OpenRouter">
      <p class="tenue3">${sp ? `Speso questo mese: ${dollari(sp.usd)} in ${sp.n} risposte.` : "Nessuna spesa questo mese."}</p></div>
      <div class="card"><b>Chiave Gemini (gratuita)</b>
      <ol style="font-size:14px;padding-left:20px"><li>Apri <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> con il tuo account Google.</li><li>"Create API key", copiala, incollala qui sotto.</li></ol>
      <p class="tenue3">Livello gratuito: nessun costo, ma Google può usare i messaggi per migliorare i suoi modelli. Per le foto del fisico evita il viso. La chiave resta solo su questo telefono e non entra nei backup.</p>
      <input type="password" autocomplete="off" data-campo="imp" data-k="chiave" value="${esc(S.imp.chiave)}" placeholder="Incolla la chiave">
      <label class="etich" style="margin-top:10px">Modello</label>
      <div class="fila" style="flex-wrap:nowrap"><input data-campo="imp" data-k="modello" value="${esc(S.imp.modello)}"><button class="btn piccolo" data-az="trovaModelli">Trova modelli</button></div>
      <div id="modelli"></div></div>
      <div class="card"><b>Profilo per il coach</b><p class="tenue3">Chi sei, obiettivi, dolori, attrezzatura della palestra. Si compila da solo con il file di partenza preparato sul Mac; puoi modificarlo.</p>
      <textarea data-campo="imp" data-k="profilo" style="min-height:200px">${esc(S.imp.profilo)}</textarea></div>`;
  }
  function vAiuto() {
    vista.innerHTML = `<p><a href="#" data-az="vai" data-v="altro">← Altro</a></p><h1>Niente distrazioni</h1>
      <div class="card"><b>Una volta sola (Pixel 9a)</b><ol style="font-size:15px;padding-left:20px">
      <li>Impostazioni → Sicurezza e privacy → Altre impostazioni di sicurezza → <b>Blocco app</b> (o "Fissa app"): attivalo.</li>
      <li>Attiva anche <b>"Chiedi il PIN prima di sbloccare"</b>.</li></ol></div>
      <div class="card"><b>In palestra</b><ol style="font-size:15px;padding-left:20px">
      <li>Apri Work-out.</li><li>Tocca il pulsante delle app recenti (o scorri dal basso e fermati).</li><li>Tocca l'icona di Work-out in alto → <b>Blocca</b>.</li></ol>
      <p class="tenue" style="font-size:14px">Il telefono resta su Work-out: niente notifiche, niente altre app. Per uscire: tieni premuti indietro + recenti (o scorri in su e tieni premuto) e metti il PIN. Il PIN è la frizione che ti fa fermare un secondo.</p></div>
      <div class="card"><b>In più</b><p style="font-size:14px">Modalità Non disturbare programmata negli orari della palestra (Impostazioni → Notifiche → Non disturbare → Pianificazioni).</p></div>`;
  }

  // ---------------- backup ----------------
  const SEGNO = "=== Dati per ripristinare l'app: non modificare sotto questa riga ===";
  async function esporta(soloFile) {
    const foto = [];
    for (const f of await DB.tutti("foto")) foto.push({ id: f.id, data: f.data, posa: f.posa, mime: f.blob.type, b64: await A.blobBase64(f.blob) });
    const imp = senzaSegreti(S.imp);
    const dati = { app: "seduta", formato: 1, esportato: new Date().toISOString(), programma: P.versione, sedute: S.sedute, corpo: S.corpo, chat: S.chat, impostazioni: imp, foto };
    // con la scheda propria lo stesso file si legge a occhio (sopra) e si ricarica nell'app (sotto)
    const leggibile = P.libera ? "WORK-OUT · allenamenti al " + oggi() + "\n\n" + [...S.sedute].filter(s => !s.iniziale).sort((a, b) => (a.data < b.data ? 1 : -1)).map(s => M.testoSeduta(P, s)).join("\n\n") + "\n\n" + SEGNO + "\n" : "";
    const testo = leggibile + JSON.stringify(dati);
    const nome = P.libera ? `Work-out ${oggi()}.txt` : `seduta-backup-${oggi()}.txt`;
    const file = new File([testo], nome, { type: "text/plain" });
    let fatto = false, scaricato = false;
    try {
      if (!soloFile && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: nome }); fatto = true; }
    } catch (e) { if (e.name === "AbortError") return; }
    if (!fatto) {
      const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = nome; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000); fatto = scaricato = true;
    }
    S.imp.ultimoBackup = oggi(); S.imp.daSalvare = false; await salvaImp();
    if (P.libera) toast(scaricato ? "File scaricato in Download: caricalo su Drive." : "Copia inviata ✓", 4000);
    else toast("Backup creato (" + Math.round(testo.length / 1024) + " KB). Salvalo in Drive → Assistenti/Palestra/Registro.", 4000);
    render();
  }
  async function importa(file) {
    let d;
    try { const t = await file.text(), i = t.indexOf(SEGNO); d = JSON.parse(i < 0 ? t : t.slice(i + SEGNO.length)); } catch (_) { return toast("File non valido."); }
    if (d.app !== "seduta") return toast("Non è un backup di Work-out.");
    const n = { sedute: 0, corpo: 0, foto: 0, chat: 0 };
    for (const s of d.sedute || []) { await DB.metti("sedute", s); n.sedute++; }
    for (const c of d.corpo || []) { await DB.metti("corpo", c); n.corpo++; }
    for (const c of d.chat || []) { await DB.metti("chat", c); n.chat++; }
    for (const f of d.foto || []) {
      const bin = atob(f.b64); const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      await DB.metti("foto", { id: f.id, data: f.data, posa: f.posa, blob: new Blob([u], { type: f.mime || "image/jpeg" }) }); n.foto++;
    }
    // un backup senza scheda propria è di chi segue il programma incluso
    const schedaB = d.scheda || (d.impostazioni && d.impostazioni.scheda);
    if (schedaB) S.imp.scheda = schedaB; else if (n.sedute && !S.imp.scheda) S.imp.nuovoUtente = false;
    await salvaImp(); attivaProgramma();
    if (d.impostazioni) {
      const imp = senzaSegreti(d.impostazioni);
      for (const k of Object.keys(imp)) if (imp[k] !== "" && imp[k] != null) S.imp[k] = imp[k];
      await salvaImp(); applicaTema(); attivaProgramma();
    }
    S.sedute = await DB.tutti("sedute"); S.corpo = await DB.tutti("corpo"); S.chat = (await DB.tutti("chat")).sort((a, b) => a.ts - b.ts);
    toast(`Importati: ${n.sedute} sedute, ${n.corpo} giorni di dati corpo, ${n.foto} foto.`, 4000);
    vai("oggi");
  }

  // ---------------- eventi ----------------
  document.addEventListener("click", async ev => {
    const nav = ev.target.closest("#nav button");
    if (nav) { S.riepilogo = S.vista === "oggi" ? S.riepilogo : S.riepilogo; return vai(nav.dataset.vai); }
    const el = ev.target.closest("[data-az]");
    if (!el) return;
    const az = el.dataset.az, b = S.bozza;
    if (el.tagName === "A") ev.preventDefault();
    const v = b && el.dataset.id ? b.esercizi[el.dataset.id] : null;
    const i = el.dataset.i != null ? +el.dataset.i : null;
    switch (az) {
      case "vai": return vai(el.dataset.v);
      case "pront": { const k = el.dataset.k, x = +el.dataset.v; if (S.pront[k] === x) delete S.pront[k]; else S.pront[k] = x; S.forma = M.prontezza(S.pront); return render(); }
      case "inizia":
        if (S.sedute.some(s => s.seduta === el.dataset.l && s.data >= M.lunediDi(oggi()) && !s.iniziale) && !confirm(`Hai già fatto ${el.dataset.l} questa settimana. La rifai?`)) return;
        return inizia(el.dataset.l);
      case "conD": return cambiaConD(el.dataset.v === "1");
      case "ok": {
        const s = v.serie[i];
        const fila = el.closest(".serie");
        const ik = fila && fila.querySelector('input[data-c="kg"]'), ir = fila && fila.querySelector('input[data-c="rip"]');
        if (ik && v.mostraKg) s.kg = num(ik.value);
        if (ir) s.rip = num(ir.value);
        for (const inp of document.querySelectorAll(`input[data-campo="serie"][data-id="${CSS.escape(v.id)}"][data-i="${i}"][data-s]`)) {
          const d = s.drop && s.drop[+inp.dataset.s];
          if (d) d[inp.dataset.c] = num(inp.value);
        }
        s.ok = !s.ok;
        if (s.ok) {
          vibra();
          if (v.mostraKg && s.kg == null) { s.ok = false; toast("Inserisci il carico."); return render(); }
          if (s.rip == null) { s.ok = false; toast("Inserisci le ripetizioni."); return render(); }
          // il carico corretto passa alle serie successive non ancora fatte
          for (let j = i + 1; j < v.serie.length; j++) if (!v.serie[j].ok && v.mostraKg) v.serie[j].kg = s.kg;
          if (i === 0) controlloPrima(v);
        }
        salvaBozza(); return render();
      }
      case "rir": v.serie[i].rir = v.serie[i].rir === +el.dataset.v ? null : +el.dataset.v; if (i === 0) controlloPrima(v); salvaBozza(); return render();
      case "passo": {
        const c = el.dataset.c, dlt = +el.dataset.d;
        if (el.dataset.s != null) {
          const d = v.serie[i].drop[+el.dataset.s], inp = el.parentElement.querySelector("input");
          if (inp) d[c] = num(inp.value);
          if (c === "kg") d.kg = Math.max(0, +((num(d.kg) ?? 0) + dlt * v.inc).toFixed(2));
          else { d.rip = Math.max(0, (num(d.rip) ?? 0) + dlt); d.auto = false; }
          salvaBozza(); return render();
        }
        const s = v.serie[i];
        const inp = el.parentElement.querySelector("input");
        if (inp) s[c] = num(inp.value);
        if (c === "kg") {
          const base = num(s.kg) ?? (v.kgPiano ?? 0);
          s.kg = Math.max(0, +(base + dlt * v.inc).toFixed(2));
          for (let j = i + 1; j < v.serie.length; j++) if (!v.serie[j].ok) v.serie[j].kg = s.kg;
        } else { s.rip = Math.max(0, (num(s.rip) ?? 0) + dlt); ricalcolaScalo(v, i); }
        salvaBozza(); return render();
      }
      case "piuSerie": { const u = v.serie[v.serie.length - 1]; v.serie.push({ kg: u.kg, rip: u.rip, rir: null, ok: false }); v.ripTarget.push(v.ripTarget[v.ripTarget.length - 1]); salvaBozza(); return render(); }
      case "menoSerie": { const u = v.serie[v.serie.length - 1]; if (u.ok && !confirm("L'ultima serie è già confermata. La tolgo?")) return; v.serie.pop(); v.ripTarget.pop(); salvaBozza(); return render(); }
      case "dividi": dividiSerie(v); salvaBozza(); return render();
      case "togliScalo": v.serie[i].drop.splice(+el.dataset.s, 1); if (!v.serie[i].drop.length) delete v.serie[i].drop; salvaBozza(); return render();
      case "tecnica": v.tecnica = !v.tecnica; salvaBozza(); return render();
      case "dolore": v.dolore = !v.dolore; if (v.dolore) toast("Segnato. Dolore sopra 3 su 10: chiudi l'esercizio qui."); salvaBozza(); return render();
      case "salta": v.saltato = !v.saltato; salvaBozza(); return render();
      case "cambia": S.cerca = ""; S.sotto = S.sotto && S.sotto.id === v.id && S.sotto.tipo === "cambia" ? null : { id: v.id, tipo: "cambia" }; return render();
      case "cercaChip": { S.cerca = S.cerca === el.dataset.q ? "" : el.dataset.q; const inp = $("#cercaEs"); if (inp) inp.value = S.cerca; $("#risCerca").innerHTML = risultatiCerca(v); for (const c of document.querySelectorAll('[data-az="cercaChip"]')) c.classList.toggle("si", c.dataset.q === S.cerca); return; }
      case "scegliCat": return scegliAlternativa(el.dataset.id, null, null, el.dataset.k);
      case "togliAggiunto": b.ordine = b.ordine.filter(x => x !== v.id); delete b.esercizi[v.id]; salvaBozza(); return render();
      case "zona": { const k = el.dataset.k; S.zone = S.zone.includes(k) ? S.zone.filter(x => x !== k) : S.zone.concat(k); return render(); }
      case "zoneUltime": { const u = [...S.sedute].filter(s => s.dolori && s.dolori.length).sort((a, c) => (a.data < c.data ? 1 : -1))[0]; S.zone = u.dolori.filter(d => K.ZONE[d]); S.zoneTesto = u.dolori.filter(d => !K.ZONE[d]).map(K.nomeDolore).join(" "); return render(); }
      case "zoneNo": S.zoneViste = true; return render();
      case "zonaSed": { const k = el.dataset.k, z = b.dolori || []; b.dolori = z.includes(k) ? z.filter(x => x !== k) : z.concat(k); salvaBozza(); return render(); }
      case "adattaApri": Object.assign(b, { adattaAperto: true, adattaScelte: b.adattaScelte || {}, adattaRiemp: b.adattaRiemp || [], dolori: b.dolori || [] }); salvaBozza(); render(); return window.scrollTo(0, 0);
      case "adattaChiudi": b.adattaAperto = false; salvaBozza(); return render();
      case "adattaApplica": return applicaDolore();
      case "info": S.sotto = S.sotto && S.sotto.id === v.id && S.sotto.tipo === "info" ? null : { id: v.id, tipo: "info" }; return render();
      case "scegliAlt": return scegliAlternativa(el.dataset.id, el.dataset.alt || null, null);
      case "altLibero": { const n = S.cerca.trim(); if (!n) return toast("Scrivi il nome dell'esercizio."); return scegliAlternativa(el.dataset.id, null, n); }
      case "chiediCoach": S.bozzaDomanda = `Come si esegue bene ${v.nome}? Punti chiave, errori comuni e come capire il RIR.`; return vai("coach");
      case "fine": return fineSeduta();
      case "annulla":
        if (!confirm(b.modifica ? "Annullo la modifica? La seduta salvata resta com'era." : "Annullo la seduta? Le serie segnate andranno perse.")) return;
        S.bozza = null; await DB.kvMetti("bozza", null); return render();
      case "chiudiRiepilogo": S.riepilogo = null; return render();
      case "copia": case "condividiTesto": {
        const s = S.sedute.find(x => x.id === S.riepilogo), t = s ? M.testoSeduta(P, s) : "";
        if (az === "copia") { try { await navigator.clipboard.writeText(t); toast("Copiato."); } catch (_) { toast("Copia non riuscita."); } }
        else { try { await navigator.share({ text: t }); } catch (e) { if (e.name !== "AbortError") { try { await navigator.clipboard.writeText(t); toast("Copiato."); } catch (_) {} } } }
        return;
      }
      case "esporta": return esporta(el.dataset.v === "file");
      case "modificaSed": return modificaSeduta(el.dataset.id);
      case "eliminaSed": if (confirm("Elimino questa seduta?")) { await DB.togli("sedute", el.dataset.id); S.sedute = S.sedute.filter(s => s.id !== el.dataset.id); await segnaDrive({ tolta: el.dataset.id }); render(); sincronizzaDrive(); } return;
      case "salvaPartenza": return salvaPartenza();
      case "condividiScheda": return condividiScheda(S.imp.scheda);
      case "installa": { const i = S.installa; S.installa = null; if (i) { i.prompt(); await i.userChoice.catch(() => {}); } return render(); }
      case "leggiScheda": return leggiScheda();
      case "salvaScheda": return salvaScheda();
      case "modificaScheda": chiudiEditor(); S.schedaLetta = X.perEditor(K, S.imp.scheda); render(); return window.scrollTo(0, 0);
      case "schedaVuota": chiudiEditor(); Object.assign(S, { schedaNuova: true, schedaLetta: { giorni: [{ nome: "Giorno 1", esercizi: [] }], saltate: [] }, aggiungi: 0 }); render(); return window.scrollTo(0, 0);
      case "chiudiEditor": chiudiEditor(); return primoAvvio() ? vai("oggi") : render();
      case "mandaScheda": { const p = pulita(S.schedaLetta); return p.giorni.length ? condividiScheda(p) : toast("Aggiungi almeno un esercizio."); }
      case "chiediAI": return chiediAI();
      case "annullaAI": Object.assign(S, { schedaLetta: S.schedaPrima, schedaPrima: null, schedaDiff: null }); return render();
      case "aggiungiGiorno": S.schedaLetta.giorni.push({ nome: "Giorno " + (S.schedaLetta.giorni.length + 1), esercizi: [] }); S.aggiungi = S.schedaLetta.giorni.length - 1; S.cercaSch = ""; return render();
      case "togliGiorno": S.schedaLetta.giorni.splice(+el.dataset.g, 1); S.aggiungi = null; return render();
      case "aggiungiEs": S.aggiungi = S.aggiungi === +el.dataset.g ? null : +el.dataset.g; S.cercaSch = ""; return render();
      case "chipSch": S.cercaSch = S.cercaSch === el.dataset.q ? "" : el.dataset.q; return render();
      case "scegliSch": {
        const e = K.tutti().find(x => x.chiave === el.dataset.k), nome = (S.cercaSch || "").trim();
        S.schedaLetta.giorni[S.aggiungi].esercizi.push(e ? X.dalCatalogo(e) : { testo: nome, nome, chiave: null, certo: true, opzioni: [], serie: 3, range: [8, 10], kg: null, nota: "" });
        S.aggiungi = null; S.cercaSch = ""; toast((e ? e.nome : nome) + " aggiunto"); return render();
      }
      case "suRiga": { const l = S.schedaLetta.giorni[+el.dataset.g].esercizi, q = +el.dataset.j; l.splice(q - 1, 0, l.splice(q, 1)[0]); return render(); }
      case "togliRiga": { const g = S.schedaLetta.giorni[+el.dataset.g]; g.esercizi.splice(+el.dataset.j, 1); return render(); }
      case "programmaIncluso":
        if (S.bozza) return toast("Prima chiudi la seduta in corso.");
        if (!confirm("Torno al programma incluso? Le sedute fatte restano; la tua scheda viene tolta.")) return;
        S.imp.scheda = null; await salvaImp(); attivaProgramma(); toast("Programma incluso attivo."); return vai("oggi");
      case "palestra":
        if (el.dataset.v === "annulla") { if (!confirm("Torno ai carichi delle macchine di prima?")) return; S.imp.nuovaPalestra = null; }
        else { if (!confirm("Da oggi macchine e cavi ripartono da zero (te li fa ritrovare). Bilancieri e manubri restano. Confermi?")) return; S.imp.nuovaPalestra = oggi(); }
        await salvaImp(); toast(S.imp.nuovaPalestra ? "Fatto: palestra nuova da oggi." : "Annullato."); return render();
      case "tema": S.imp.tema = el.dataset.v; await salvaImp(); applicaTema(); return render();
      case "trovaModelli": {
        const box = $("#modelli"); box.innerHTML = "<p class='tenue3'>Cerco…</p>";
        try {
          const ms = await A.elencaModelli(S.imp.chiave);
          box.innerHTML = ms.length ? ms.map(m => `<button class="btn piccolo" style="margin:4px 4px 0 0" data-az="scegliModello" data-v="${esc(m.id)}">${esc(m.id)}</button>`).join("") : "<p>Nessun modello trovato.</p>";
        } catch (e) { box.innerHTML = `<div class="avviso errore">${esc(e.message)}</div>`; }
        return;
      }
      case "driveTutto": { toast("Invio di tutte le sedute…"); const r = await sincronizzaDrive(true); if (r && r.stato === "ok") toast("Drive aggiornato ✓"); return; }
      case "driveCollega": {
        // di solito basta uscire dal campo (evento change); qui per chi tocca il pulsante senza uscire
        const inp = document.querySelector('[data-campo="driveUrl"]');
        if (inp && inp.value.trim() && !S.imp.driveUrl) inp.dispatchEvent(new Event("change", { bubbles: true }));
        else if (!inp || !inp.value.trim()) toast("Incolla prima l'indirizzo che finisce con /exec.");
        return;
      }
      case "driveScollega": if (!confirm("Scollego Drive? I file già caricati restano.")) return; S.imp.driveUrl = ""; await salvaImp(); return render();
      case "fornitore": S.imp.fornitore = el.dataset.v; await salvaImp(); toast(el.dataset.v === "gemini" ? "Coach: Gemini." : "Coach: OpenRouter."); return render();
      case "modelloOR": S.imp.modelloOR = el.dataset.v; await salvaImp(); toast("Modello: " + nomeModello(el.dataset.v)); return render();
      case "scegliModello": S.imp.modello = el.dataset.v; await salvaImp(); toast("Modello: " + el.dataset.v); return render();
      case "chip": { S.bozzaDomanda = CHIP[+el.dataset.i][1](); render(); const t = $("#domanda"); if (t) { t.focus(); const k = t.value.indexOf("["); if (k >= 0) t.setSelectionRange(k, t.value.indexOf("]", k) + 1); } return; }
      case "allegaCorpo": {
        const c = S.corpo.filter(x => x.foto && Object.keys(x.foto).length).sort((a, b) => (a.data < b.data ? 1 : -1))[0];
        if (!c) return toast("Nessuna foto del fisico: aggiungile in Corpo.");
        S.allegati = [...new Set([...S.allegati, ...Object.values(c.foto)])].slice(0, 6);
        S.bozzaDomanda = ($("#domanda") || {}).value || `Ecco le mie foto del ${dataBreve(c.data)}. Cosa noti? Cosa devo migliorare?`; return render();
      }
      case "coachFoto": {
        const a = S.corpo.find(x => x.id === el.dataset.a), bb = S.corpo.find(x => x.id === el.dataset.b);
        S.allegati = [...Object.values(a.foto), ...(a.id !== bb.id ? Object.values(bb.foto) : [])].slice(0, 6);
        S.bozzaDomanda = `Confronta le foto del ${dataBreve(a.data)} (le prime) con quelle del ${dataBreve(bb.data)} (le ultime), stessa posa. Tieni conto di luce e postura; dimmi cosa è cambiato davvero e cosa no.`;
        return vai("coach");
      }
      case "togliAllegato": S.allegati.splice(i, 1); return render();
      case "invia": return invia();
      case "mandaApp": return mandaApp();
      case "nuovaChat":
        if (!confirm("Cancello la conversazione? (Le sedute e i dati non si toccano.)")) return;
        for (const m of S.chat) await DB.togli("chat", m.id);
        S.chat = []; return render();
    }
  });

  document.addEventListener("input", ev => {
    const el = ev.target;
    if (el.id === "domanda") { S.bozzaDomanda = el.value; el.style.height = "auto"; el.style.height = Math.min(140, el.scrollHeight) + "px"; }
    // ricerca esercizi: si aggiorna solo la lista, così la tastiera resta aperta
    if (el.id === "cercaSch") { S.cercaSch = el.value; $("#risSch").innerHTML = rosaEsercizi(); }
    if (el.id === "cercaEs" && S.bozza) { S.cerca = el.value; const v = S.bozza.esercizi[el.dataset.id], r = $("#risCerca"); if (v && r) r.innerHTML = risultatiCerca(v); }
  });
  document.addEventListener("change", async ev => {
    const el = ev.target, c = el.dataset.campo;
    if (!c) return;
    const b = S.bozza;
    if (c === "zoneTesto") { S.zoneTesto = el.value; return render(); }
    if (c === "doloriTestoSed") { b.doloriTesto = el.value; salvaBozza(); return render(); }
    if (c === "adattaScelta") { b.adattaScelte[el.dataset.id] = el.value; salvaBozza(); return render(); }
    if (c === "adattaRiemp") { const k = el.dataset.k; b.adattaRiemp = el.checked ? b.adattaRiemp.concat(k) : b.adattaRiemp.filter(x => x !== k); return salvaBozza(); }
    if (c === "serie") {
      const v = b.esercizi[el.dataset.id], i = +el.dataset.i, s = v.serie[i];
      const x = num(el.value);
      if (el.dataset.s != null) {
        const d = s.drop && s.drop[+el.dataset.s];
        if (d) { d[el.dataset.c] = x; if (el.dataset.c === "rip") d.auto = false; }
        const t = document.getElementById(`tot-${v.id}-${i}`); if (t) t.textContent = totScalo(v, i);
        return salvaBozza();
      }
      if (el.dataset.c === "kg") {
        s.kg = x;
        for (let j = i + 1; j < v.serie.length; j++) if (!v.serie[j].ok) {
          v.serie[j].kg = x;
          const inp = document.querySelector(`input[data-campo="serie"][data-id="${CSS.escape(v.id)}"][data-i="${j}"][data-c="kg"]`);
          if (inp) inp.value = x == null ? "" : kg(x);
        }
      } else {
        s.rip = x;
        if (s.drop) {
          ricalcolaScalo(v, i);
          const di = document.querySelector(`input[data-campo="serie"][data-id="${CSS.escape(v.id)}"][data-i="${i}"][data-s="0"][data-c="rip"]`);
          if (di && s.drop[0]) di.value = s.drop[0].rip ?? "";
          const t = document.getElementById(`tot-${v.id}-${i}`); if (t) t.textContent = totScalo(v, i);
        }
      }
      // niente render qui: su Android il change arriva quando si tocca ✓ e il ridisegno farebbe perdere il tocco
      return salvaBozza();
    }
    if (c === "notaSeduta") { b.nota = el.value; return salvaBozza(); }
    if (c === "notaEs") { b.esercizi[el.dataset.id].notaUtente = el.value; return salvaBozza(); }
    if (c === "schedaPdf" && el.files[0]) { const f = el.files[0]; el.value = ""; return leggiPdf(f); }
    if (c === "richiestaAI") { S.richiestaAI = el.value; return; }
    if (c === "schedaTesto") { S.schedaTesto = el.value; return; }
    if (c === "riga") {
      const x = S.schedaLetta.giorni[+el.dataset.g].esercizi[+el.dataset.j], k = el.dataset.k;
      if (k === "chiave") { if (x.mio == null) x.mio = x.nome; x.chiave = el.value || null; x.nome = x.chiave ? K.tutti().find(e => e.chiave === x.chiave).nome : x.mio; x.certo = true; return render(); }
      if (k === "serie") x.serie = Math.min(10, Math.max(1, Math.round(num(el.value)) || x.serie));
      if (k === "kg") x.kg = num(el.value);
      if (k === "range") { const v = (el.value.match(/\d+/g) || []).map(Number).filter(a => a > 0 && a < 1000); if (v.length) x.range = [Math.min(...v), Math.max(...v)]; }
      return;
    }
    if (c === "giornoNome") { S.schedaLetta.giorni[+el.dataset.g].nome = el.value.trim(); return; }
    if (c === "corpoData") { S.corpoData = el.value || oggi(); return render(); }
    if (c === "corpo") {
      const d = S.corpoData || oggi(), k = el.dataset.k;
      await salvaCorpo(d, e => {
        if (k === "peso") e.peso = num(el.value);
        else if (k === "nota") e.nota = el.value;
        else { e.misure = e.misure || {}; e.misure[k] = num(el.value); }
      });
      toast("Salvato."); return k === "peso" ? render() : undefined;
    }
    if (c === "fotoCorpo" && el.files[0]) {
      const d = S.corpoData || oggi(), k = el.dataset.k;
      const f = el.files[0]; el.value = "";
      const blob = await comprimi(f);
      const id = "corpo-" + d + "-" + k;
      await DB.metti("foto", { id, data: d, posa: k, blob });
      urlFoto.delete(id);
      await salvaCorpo(d, e => { e.foto = e.foto || {}; e.foto[k] = id; });
      toast("Foto salvata."); return render();
    }
    if (c === "confronto") { if (el.dataset.k === "A") S.confrontoA = el.value; else S.confrontoB = el.value; return render(); }
    if (c === "allegaFoto" && el.files[0]) {
      const f = el.files[0]; el.value = "";
      const blob = await comprimi(f, 1280, 0.8);
      const id = "chat-" + uid();
      await DB.metti("foto", { id, data: oggi(), posa: "chat", blob });
      S.allegati.push(id); return render();
    }
    if (c === "imp") { S.imp[el.dataset.k] = el.value.trim(); await salvaImp(); return toast("Salvato."); }
    if (c === "driveUrl") {
      const u = el.value.trim();
      if (u && !G.urlValido(u)) return toast("Indirizzo non valido: copia quello che finisce con /exec.", 4000);
      S.imp.driveUrl = u;
      // codice segreto dell'app: lo script accetta solo il primo che riceve
      if (u && !S.imp.driveToken) S.imp.driveToken = G.nuovoCodice();
      await salvaImp(); render();
      if (u) { const r = await sincronizzaDrive(true); toast(r && r.stato === "ok" ? "Collegato: sedute caricate su Drive ✓" : "Salvato, ma l'invio non è riuscito: vedi sotto.", 4000); }
      return;
    }
    if (c === "importa" && el.files[0]) { const f = el.files[0]; el.value = ""; return importa(f); }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && S.bozza) { clearTimeout(timerBozza); DB.kvMetti("bozza", S.bozza); }
    if (!document.hidden) sincronizzaDrive();
  });
  window.addEventListener("online", () => sincronizzaDrive());
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); S.installa = e; if (!S.bozza && S.vista === "oggi") render(); });
  window.addEventListener("hashchange", () => { if (/^#s=/.test(location.hash)) return apriLink(location.hash); const h = location.hash.slice(1); if (h && h !== S.vista) { S.vista = h; render(); } });

  avvio().catch(e => { vista.innerHTML = `<div class="avviso errore">Errore all'avvio: ${esc(e.message)}</div>`; });
})();
