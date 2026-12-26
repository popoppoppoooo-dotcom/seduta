// Catalogo di tutti gli esercizi: quelli del programma, delle alternative e altri comuni,
// con muscoli, articolazioni che caricano e range di ripetizioni sensato.
// Serve a "Cambia" (ricerca per nome, muscolo o attrezzo, anche con nomi approssimativi)
// e ai dolori di inizio seduta (quali esercizi caricano la zona, con cosa sostituirli).
// Funziona nel browser (globalThis.Catalogo) e in node (require) per i test.
(function (root) {
  "use strict";

  // muscoli: chiave → [nome, parole con cui si cerca]. Le parole di gruppo (gambe, braccia,
  // schiena) stanno in più muscoli: "gambe" trova quadricipiti, femorali, glutei e polpacci.
  const MUSCOLI = {
    petto: ["Petto", "pettorali pettorale chest pecs"],
    dorsali: ["Dorsali", "dorsale gran dorsale lat lats schiena"],
    schienaAlta: ["Schiena alta", "romboidi trapezio medio dorso schiena"],
    trapezio: ["Trapezio", "trapezi collo"],
    spalle: ["Spalle", "spalla deltoidi deltoide anteriore laterale shoulder"],
    deltPost: ["Deltoidi posteriori", "deltoide posteriore posteriori rear delt spalle spalla"],
    cuffia: ["Cuffia dei rotatori", "rotatori cuffia spalle spalla"],
    bicipiti: ["Bicipiti", "bicipite biceps braccia braccio"],
    avambracci: ["Avambracci", "avambraccio presa braccia"],
    tricipiti: ["Tricipiti", "tricipite triceps braccia braccio"],
    quadricipiti: ["Quadricipiti", "quadricipite quad cosce coscia gambe gamba"],
    femorali: ["Femorali", "femorale ischiocrurali hamstring gambe gamba"],
    glutei: ["Glutei", "gluteo sedere glutes gambe"],
    adduttori: ["Adduttori", "adduttore interno coscia gambe"],
    polpacci: ["Polpacci", "polpaccio calf gambe"],
    addome: ["Addome", "addominali addominale core abs obliqui pancia"],
    lombari: ["Lombari", "lombare schiena bassa"],
    potenza: ["Potenza", "salti esplosivi pliometria"]
  };
  // parole di gruppo: valgono per la ricerca, non per capire quale muscolo fa male
  const GENERICHE = new Set("gambe gamba braccia braccio schiena core presa cosce coscia collo spalla spalle bassa anteriore laterale posteriore posteriori interno medio".split(" "));

  // zone che un dolore può toccare: chiave → [nome, codice nelle righe, parole]
  const ZONE = {
    ginocchio: ["Ginocchio", "gin", "ginocchio ginocchia rotula rotuleo menisco crociato"],
    schiena: ["Schiena bassa", "sch", "schiena lombare lombari lombo sciatica ernia strega"],
    spalla: ["Spalla", "spa", "spalla spalle cuffia sovraspinato"],
    gomito: ["Gomito", "gom", "gomito gomiti epicondilite epitrocleite"],
    polso: ["Polso", "pol", "polso polsi mano mani dita pollice"],
    anca: ["Anca", "anc", "anca anche inguine pube bacino"],
    caviglia: ["Caviglia", "cav", "caviglia caviglie piede piedi achille tallone"],
    collo: ["Collo", "col", "collo cervicale cervicali"]
  };
  const CODICE = Object.fromEntries(Object.entries(ZONE).map(([k, z]) => [z[1], k]));

  // Muscoli su cui l'utente vuole crescere (profilo): servono quando un dolore toglie
  // serie e non c'è un sostituto per lo stesso muscolo.
  const PRIORITA = ["spalle", "bicipiti", "tricipiti", "petto", "addome"];

  // Una riga per esercizio:
  // chiave | nome | muscoli primari | secondari | zone (1 = carica un po', 2 = carica molto) |
  // range sensato | incremento kg | tipo (k = con carico, c = corpo libero, s = salti; L = per lato) |
  // id già usati nello storico (programma e alternative: i carichi si ritrovano da lì) | parole in più |
  // esercizio parente per stimare il primo carico (chiave*fattore sul suo carico), facoltativo
  const RIGHE = `
squatBil|Squat con bilanciere|quadricipiti glutei|adduttori lombari|gin2 sch2 anc1|3-8|2.5|k|A.squat|back squat
hackSquat|Hack squat|quadricipiti|glutei|gin2|8-12|5|k|A.hack|macchina
pendulumSquat|Pendulum squat|quadricipiti|glutei|gin2|8-12|5|k|alt.pendulumSquat|macchina
smithSquat|Squat alla Smith machine|quadricipiti glutei||gin2 sch1|6-12|5|k|alt.smithSquat|multipower
boxSquat|Box squat con bilanciere|quadricipiti glutei|lombari|gin2 sch1|3-8|2.5|k|alt.boxSquat||squatBil*0.9
frontSquat|Front squat|quadricipiti|glutei addome|gin2 sch1 pol1|4-8|2.5|k||squat frontale bilanciere|squatBil*0.8
squatLibero|Squat a corpo libero|quadricipiti glutei||gin1|8-20|0|c||air squat
gobletSquat|Goblet squat con manubrio|quadricipiti glutei|addome|gin2|8-15|2|k|alt.gobletSquat|
legPress|Leg press|quadricipiti glutei||gin2 sch1|8-15|5|k|alt.legPress|pressa 45 macchina
legPressUnaGamba|Leg press a una gamba|quadricipiti glutei||gin2|8-15|5|kL|alt.legPressUnaGamba|pressa monolaterale
legExtension|Leg extension|quadricipiti||gin2|10-15|5|k||macchina estensioni
bulgari|Affondi bulgari|quadricipiti glutei|adduttori|gin2 anc1|6-12|2|kL|A.bulgari|squat bulgaro manubri
splitSquat|Split squat a terra|quadricipiti glutei|adduttori|gin2|8-12|2|kL|alt.splitSquat|affondi manubri
affondiIndietro|Affondi indietro alternati|quadricipiti glutei|adduttori|gin2|8-12|2|kL|alt.affondiIndietro|manubri
affondiCamminati|Affondi camminati|quadricipiti glutei|adduttori|gin2 cav1|8-12|2|kL||manubri
stepUp|Step-up su box|quadricipiti glutei||gin2|8-12|2|kL|alt.stepUp|manubri gradino
staccoTerra|Stacco da terra|glutei femorali|lombari dorsali quadricipiti trapezio avambracci|sch2 gin1 anc1|3-8|2.5|k|C.stacco alt.staccoAltroBilanciere|deadlift bilanciere
trapBar|Stacco con trap bar|quadricipiti glutei femorali|lombari trapezio avambracci|gin2 sch1|4-8|2.5|k|alt.trapBar|esagonale
staccoRialzo|Stacco da rialzo (rack pull)|glutei femorali lombari|trapezio dorsali avambracci|sch2|3-8|2.5|k|alt.staccoDaRialzo|bilanciere pin
rdl|Stacco rumeno con bilanciere|femorali glutei|lombari avambracci|sch2 anc1|6-12|2.5|k|C.rdl alt.rdlAltroBilanciere|rdl smith
rdlManubri|Stacco rumeno con manubri|femorali glutei|lombari|sch2 anc1|8-12|2|k|alt.rdlManubri alt.staccoRumenoManubri|rdl|rdl*0.38
goodMorning|Good morning con bilanciere|femorali lombari glutei||sch2 anc1|8-12|2.5|k||
hipThrust|Hip thrust con bilanciere|glutei|femorali|gin1 sch1|6-12|5|k|alt.hipThrust|ponte glutei
gluteBridge|Ponte glutei a terra|glutei|femorali||10-20|2.5|k||glute bridge disco manubrio
pullThrough|Pull-through al cavo|glutei femorali||sch1|10-15|2.5|k|alt.pullThrough|
iper|Iperestensioni 45°|lombari glutei|femorali|sch2|10-15|0|c|C.iper|hyperextension panca romana
iperZavorra|Iperestensioni 45° con disco|lombari glutei|femorali|sch2|8-15|2.5|k|alt.iperZavorra|hyperextension panca romana
legCurlSeduto|Leg curl seduto|femorali||gin1|8-15|5|k|A.legcurl D.legcurl|macchina
legCurlSdraiato|Leg curl sdraiato|femorali||gin1|8-15|5|k|alt.legCurlSdraiato|macchina
legCurlInPiedi|Leg curl in piedi a una gamba|femorali||gin1|10-15|2.5|kL|alt.legCurlInPiedi|macchina
ponteFemorali|Ponte per femorali con talloni su panca|femorali glutei||gin1|10-15|0|c|alt.ponteFemorali|
nordicCurl|Nordic curl|femorali||gin2|3-6|0|c||hamstring eccentrica
abductor|Abductor alla macchina|glutei||anc1|12-20|5|k||abduttori
adductor|Adductor alla macchina|adduttori||anc1|12-20|5|k||
kickbackGlutei|Slanci indietro al cavo|glutei||anc1|12-15|2.5|kL||kickback
polpacciMacchina|Polpacci alla macchina in piedi|polpacci||cav1|8-20|5|k|A.polpacci|calf
polpacciSeduto|Polpacci da seduto|polpacci||cav1|10-20|5|k|alt.polpacciSeduto|calf macchina
polpacciLegPress|Polpacci alla leg press|polpacci||cav1|10-20|5|k|alt.polpacciLegPress|calf
polpacciSmith|Polpacci alla Smith machine|polpacci||cav1 sch1|8-15|5|k|alt.polpacciSmith|calf multipower
polpacciGradino|Polpacci in piedi su un gradino|polpacci||cav1|10-20|2|k|alt.polpacciGradino|calf manubrio
saltiVerticali|Salti verticali|potenza|quadricipiti glutei polpacci|gin2 cav2|3-5|0|s|A.salti alt.saltiVerticali|jump
balzi|Balzi in lungo|potenza|quadricipiti glutei polpacci|gin2 cav2|3-3|0|s|C.balzi|salto
boxJump|Box jump con discesa a gradino|potenza|quadricipiti glutei|gin1 cav1|3-5|0|s|alt.boxJump|salto
lancioPallaMedica|Lancio della palla medica all'indietro|potenza|glutei femorali|sch1|3-5|0|s|alt.lancioPallaMedica|
pancaManubri|Panca piana con manubri|petto|tricipiti spalle|spa1|5-12|2|k|B.panca B.pancaF|distensioni
pancaManubriNeutra|Panca manubri presa neutra|petto tricipiti|spalle|spa1|6-12|2|k|alt.pancaManubriPresaNeutra alt.pancaManubriPresaNeutraPesante||pancaManubri*0.95
pancaBilanciere|Panca piana con bilanciere|petto|tricipiti spalle|spa2 pol1|4-10|2.5|k|alt.pancaBilanciere alt.pancaBilancierePesante|bench press|pancaManubri*2.3
floorPress|Floor press con manubri, sdraiato a terra|petto tricipiti|spalle|spa1|6-10|2|k||distensioni pavimento|pancaManubri*1
pancaStretta|Panca presa stretta con bilanciere|tricipiti petto|spalle|spa1 gom1 pol1|6-10|2.5|k||
inclinata30|Panca inclinata manubri a 30°|petto|spalle tricipiti|spa1|6-12|2|k|A.inclinata30 C.inclinata30 alt.inclinataManubri30|
inclinata45|Panca inclinata manubri a 45°|petto spalle|tricipiti|spa1|8-12|2|k|C.inclinata||inclinata30*0.9
inclinataBassa|Panca inclinata bassa (15-20°) con manubri|petto|spalle tricipiti|spa1|6-12|2|k|alt.inclinataBassa15 alt.inclinataBassa1530||inclinata30*1.05
inclinataBilanciere|Panca inclinata con bilanciere|petto|spalle tricipiti|spa2|5-10|2.5|k|alt.inclinataBilanciere alt.inclinataBilanciere30|
chestPress|Chest press alla macchina|petto|tricipiti spalle|spa1|6-12|5|k|alt.chestPress alt.chestPressPesante|
chestPressInclinata|Chest press inclinata alla macchina|petto|spalle tricipiti|spa1|6-12|5|k|alt.chestPressInclinata alt.chestPressInclinata30|
crociCaviBasso|Croci ai cavi dal basso|petto|spalle|spa1|10-20|2.5|k|B.crociCavi D.crociCavi alt.crociCaviDalBasso alt.crociCaviDalBasso30|cable fly
crociCaviAlto|Croci ai cavi dall'alto (crossover)|petto||spa1|10-15|2.5|k||cable crossover
crociInclinate|Croci su panca inclinata con manubri|petto||spa1|10-15|1|k|alt.crociInclinateManubri|fly
crociPiana|Croci con manubri su panca piana|petto||spa1|10-15|2|k||fly|crociInclinate*1.1
pecDeck|Pec deck (croci alla macchina)|petto||spa1|10-15|5|k||butterfly
piegamenti|Piegamenti (anche zavorrati)|petto tricipiti|spalle addome|pol1 spa1|8-20|2.5|c|alt.piegamentiZavorrati|push up flessioni
dipParallele|Dip alle parallele|petto tricipiti|spalle|spa2 gom1|6-12|2.5|c||dips
dipsPanca|Dip tra due panche|tricipiti|petto spalle|spa2 pol1|8-15|0|c|alt.dipsPanca|dips
trazioni|Trazioni|dorsali|bicipiti schienaAlta avambracci|spa1 gom1|3-12|2.5|c|A.trazioni B.trazioni C.trazioni|pull up sbarra
trazioniNeutra|Trazioni presa neutra|dorsali|bicipiti schienaAlta|spa1|3-12|2.5|c|alt.trazioniPresaNeutra|sbarra
trazioniSupina|Trazioni presa supina (chin-up)|dorsali bicipiti|schienaAlta|spa1 gom1|3-12|2.5|c|alt.trazioniPresaSupina|chin up sbarra
trazioniNegative|Trazioni negative lente|dorsali|bicipiti|spa1 gom1|3-8|2.5|c|alt.trazioniNegative|eccentriche sbarra
trazioniAssistite|Trazioni assistite alla macchina|dorsali|bicipiti schienaAlta|spa1|6-15|5|k|D.trazAss alt.trazioniAssistite|assistenza
trazioniPiedi|Rematore inverso (trazioni con i piedi a terra)|schienaAlta dorsali|bicipiti deltPost||8-15|2.5|c|alt.trazioniPiediAppoggiati|australian inverted row
latMachine|Lat machine|dorsali|bicipiti schienaAlta|spa1|6-15|5|k|B.lat alt.latMachinePesante alt.latMachineLeggera|pulldown
latNeutra|Lat machine presa neutra|dorsali|bicipiti|spa1|6-15|5|k|alt.latPresaNeutra|pulldown|latMachine*1
latUnBraccio|Pulldown a un braccio al cavo alto|dorsali||spa1|10-15|2.5|kL|alt.latUnBraccioCavoAlto|lat
pulloverManubrio|Pullover con manubrio su panca|petto dorsali|tricipiti|spa1|8-15|2|k||
pulloverCavo|Pullover al cavo a braccia tese|dorsali||spa1|10-15|2.5|k|alt.pulloverCavo|straight arm pulldown corda
pulleyBasso|Pulley basso presa stretta|dorsali schienaAlta|bicipiti deltPost|sch1|8-15|5|k|B.pulley D.pulleyStretto|rematore cavo seduto
pulleyLargo|Pulley presa larga|schienaAlta dorsali|deltPost bicipiti|sch1|8-15|5|k|alt.pulleyManigliaLarga|rematore cavo
rematoreManubrio|Rematore con manubrio a un braccio|dorsali schienaAlta|bicipiti deltPost|sch1|6-12|2|kL|C.rematore|
rematorePetto|Rematore manubri con petto appoggiato|schienaAlta dorsali|deltPost bicipiti||8-12|2|k|alt.rematorePettoAppoggiato|panca inclinata chest supported
rematoreCavo|Rematore al cavo a un braccio|dorsali schienaAlta|bicipiti||8-15|2.5|kL|alt.rematoreCavoUnBraccio|
rematoreMacchina|Rematore alla macchina|dorsali schienaAlta|bicipiti deltPost||8-12|5|k|alt.rematoreMacchina|
rematoreBilanciere|Rematore con bilanciere|dorsali schienaAlta|lombari bicipiti deltPost|sch2|6-12|2.5|k||busto flesso
tBar|T-bar row|dorsali schienaAlta|lombari bicipiti|sch2|6-12|2.5|k||rematore landmine
scrollateManubri|Scrollate con manubri|trapezio|avambracci|col1|10-15|2|k|C.scrollate|shrug
scrollateBilanciere|Scrollate con bilanciere|trapezio|avambracci|col1|8-15|2.5|k|alt.scrollateBilanciere|shrug
scrollateCavo|Scrollate al cavo basso|trapezio||col1|10-15|2.5|k|alt.scrollateCavo|shrug
scrollateSmith|Scrollate alla Smith machine|trapezio||col1|8-15|5|k|alt.scrollateSmith|shrug multipower
lateraliManubri|Alzate laterali con manubri|spalle||spa1|10-20|2|k|A.laterali B.laterali C.laterali C.lateraliExtra D.laterali|
lateraliCavo|Alzate laterali al cavo basso|spalle||spa1|12-20|1.25|kL|alt.lateraliCavo|
lateraliMacchina|Alzate laterali alla macchina|spalle||spa1|12-20|2.5|k|alt.lateraliMacchina|
lateraliScapola|Alzate laterali nel piano della scapola (fino a 70°)|spalle||spa1|12-20|2|k|alt.lateraliPianoScapola|manubri|lateraliManubri*1
lateraliSeduto|Alzate laterali da seduto, busto appoggiato|spalle||spa1|12-20|2|k|alt.lateraliSedutoAppoggiato|manubri|lateraliManubri*0.9
alzateFrontali|Alzate frontali|spalle||spa1|10-15|2|k||manubri disco
military|Military press con manubri, seduto|spalle|tricipiti|spa2|6-12|2|k|C.military|shoulder press lento
militaryInPiedi|Military press con manubri in piedi|spalle|tricipiti addome|spa2 sch1|6-12|2|k|alt.militaryInPiedi|shoulder press lento|military*0.9
militaryNeutra|Military con manubri presa neutra|spalle|tricipiti|spa1|6-12|2|k|alt.militaryPresaNeutra|shoulder press lento|military*1
spinta75|Spinta con manubri su panca a 75°|spalle|tricipiti petto|spa1|6-12|2|k||military inclinata shoulder press lento seduto|military*1
arnold|Arnold press|spalle|tricipiti|spa2|8-12|2|k||manubri|military*0.85
lentoAvanti|Lento avanti con bilanciere|spalle|tricipiti addome|spa2 sch1|4-10|2.5|k||military overhead press
shoulderPressMacchina|Shoulder press alla macchina|spalle|tricipiti|spa1|6-12|5|k|alt.shoulderPressMacchina|lento
landmine|Landmine press|spalle petto|tricipiti|spa1|8-12|2.5|kL|alt.landminePress|
tirateMento|Tirate al mento a presa larga|spalle trapezio||spa2|10-15|2.5|k||upright row
crociInvCavi|Croci inverse ai cavi|deltPost|schienaAlta|spa1|12-20|2.5|k|B.crociInv D.crociInv alt.crociInverseCavi|reverse fly
crociInvMacchina|Croci inverse alla macchina (pec deck al contrario)|deltPost|schienaAlta|spa1|12-20|2.5|k|alt.crociInvMacchina|reverse pec deck
alzatePosteriori|Alzate posteriori su panca inclinata|deltPost|schienaAlta|spa1|12-20|1|k|alt.rearDeltPancaInclinata|manubri reverse fly
facePull|Face pull|deltPost schienaAlta|cuffia|spa1|12-20|2.5|k|alt.facePullSeduto|corda
pullApart|Aperture con elastico (band pull-apart)|deltPost schienaAlta|||15-25|0|c|alt.rearDeltElastico|
yRaise|Y-raise su panca inclinata|deltPost schienaAlta|spalle cuffia|spa1|12-20|1|k||manubri
rotazioniCavi|Rotazioni esterne ai cavi|cuffia||spa1|12-20|1|kL|D.rotazioni|extrarotazioni
rotazioniFianco|Rotazioni esterne sdraiato su un fianco|cuffia|||12-20|1|kL|alt.rotazioniDecubitoLaterale|manubrio extrarotazioni
rotazioniElastico|Rotazioni esterne con elastico|cuffia|||15-20|0|cL|alt.rotazioniElastico|extrarotazioni
curlRotazione|Curl con manubri e rotazione|bicipiti|avambracci|gom1|8-15|2|k|B.curl alt.curlManubriA alt.curlSupinoLeggero|supinazione alternato
curlCavi|Curl ai cavi con barra|bicipiti|avambracci|gom1|8-15|2.5|k|A.curlCavi alt.curlCavoBarra|cavo
curlCorda|Curl al cavo con corda|bicipiti avambracci||gom1|10-15|2.5|k|alt.curlCorda|martello
curlMartello|Curl martello|bicipiti avambracci||gom1|8-15|2|k|C.martello alt.curlMartello|hammer manubri|curlRotazione*1.1
curlBilanciere|Curl con bilanciere dritto|bicipiti|avambracci|gom1 pol2|6-10|2.5|k||barbell
curlEZ|Curl con bilanciere EZ|bicipiti|avambracci|gom1 pol1|6-12|2.5|k|alt.curlEZ|
curlMacchina|Curl alla macchina|bicipiti||gom1|8-15|2.5|k|alt.curlMacchina|
curlScott|Curl alla panca Scott|bicipiti||gom2|8-12|2.5|k||preacher
curlInclinato|Curl su panca inclinata con manubri|bicipiti||gom1 spa1|8-12|2|k|||curlRotazione*0.8
curlConcentrato|Curl concentrato|bicipiti||gom1|10-15|2|kL||manubrio|curlRotazione*0.8
curlInverso|Curl a presa prona|avambracci bicipiti||gom1 pol1|10-15|2.5|k||inverso reverse
flessioniPolso|Flessioni del polso|avambracci||pol2|12-20|2|k||wrist curl
tricipitiSopraTesta|Estensioni tricipiti sopra la testa ai cavi|tricipiti||gom2 spa1|8-15|2.5|k|B.tricipiti|overhead corda
estensioniManubrio|Estensioni sopra la testa con manubrio|tricipiti||gom2 spa1|8-15|2|k|alt.estensioniManubrioSopraTesta|overhead
frenchPressInclinata|French press su panca inclinata con manubri|tricipiti||gom2|8-15|2|k|alt.frenchPressInclinata|
frenchPressEZ|French press con bilanciere EZ|tricipiti||gom2|8-12|2.5|k||skull crusher
pushBarra|Push down con barra dritta|tricipiti||gom1|8-15|2.5|k|A.pushBarra alt.pushdownBarra|pushdown cavo
pushCorda|Push down con corda|tricipiti||gom1|8-15|2.5|k|C.pushdown D.pushdown alt.pushCordaA alt.pushdownCorda|pushdown cavo
pushElastico|Push down con elastico|tricipiti||gom1|12-20|0|c|alt.tricipitiElastico|pushdown
kickback|Kickback al cavo|tricipiti||gom1|12-15|1.25|kL||
tricipitiMacchina|Tricipiti alla macchina (dip machine)|tricipiti|petto|gom1 spa1|8-15|5|k||
kneeRaise|Hanging knee raise|addome||spa1|8-20|0|c|A.knee|sbarra ginocchia
sediaRomana|Sedia romana (captain's chair)|addome|||8-20|0|c|alt.captainsChair|knee raise
crunchCavi|Crunch ai cavi in ginocchio|addome||gin1|10-20|2.5|k|B.crunch alt.crunchCavo|
crunchMacchina|Crunch alla macchina|addome|||10-20|2.5|k|alt.crunchMacchina|
crunchInverso|Crunch inverso su panca|addome||sch1|10-20|0|c|alt.crunchInversoPanca|
crunchTerra|Crunch a terra|addome||col1|15-25|0|c||
legRaise|Leg raise a terra|addome||sch1|10-20|0|c||sollevamento
deadBug|Dead bug|addome|||8-15|0|c|alt.deadBug|
pallof|Pallof press|addome|||8-12|2.5|kL|B.pallof alt.pallofElastico|antirotazione obliqui elastico
pallofGinocchio|Pallof press in mezzo ginocchio|addome||gin1|8-12|2.5|kL|alt.pallofInGinocchio|antirotazione obliqui
plank|Plank (secondi)|addome||spa1|30-60|0|c||tenuta
plankLaterale|Plank laterale (secondi)|addome||spa1|20-45|0|cL|alt.plankLaterale|obliqui tenuta
abWheel|Ab wheel (ruota)|addome|dorsali|sch2 spa1|6-12|0|c||rollout
woodchopper|Woodchopper al cavo|addome||sch1|10-15|2.5|kL||obliqui rotazione
`;

  // ---------- testo: minuscole, senza accenti, parole con la radice ----------
  const norm = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const STOP = new Set("di da a al allo alla ai agli alle con col per il lo la i gli le un uno una e ed o in su sul sullo sulla sui nel nella esercizio esercizi gradi grado mi fa male ho un po".split(" "));
  // spalle/spalla → spall, manubri/manubrio → manubr: plurali e singolari si trovano a vicenda
  const radice = t => (t.length >= 4 ? t.replace(/(io|ia|ie|i|e|a|o)$/, "") : t);
  const parole = s => norm(s).split(" ").filter(t => t && !STOP.has(t)).map(radice);

  function distanza(a, b) { // Levenshtein, per gli errori di battitura
    if (Math.abs(a.length - b.length) > 2) return 3;
    let prec = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prec[j] + 1, cur[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prec = cur;
    }
    return prec[b.length];
  }
  // quanto una parola cercata somiglia a una parola dell'esercizio
  function somiglia(q, t) {
    if (q === t) return 3;
    if (q.length >= 3 && t.startsWith(q)) return 2;
    if (q.length >= 5 && t.length >= 4 && q[0] === t[0] && distanza(q, t) <= (q.length >= 8 ? 2 : 1)) return 1.5;
    return 0;
  }

  // ---------- costruzione ----------
  function costruisci(righe) {
    const lista = [];
    for (const r of righe.trim().split("\n")) {
      const [chiave, nome, prim, sec, zone, range, inc, tipo, ids, extra, rif] = r.split("|").map(x => x.trim());
      const z = {};
      for (const c of zone.split(" ").filter(Boolean)) z[CODICE[c.slice(0, 3)]] = +c.slice(3);
      const [lo, hi] = range.split("-").map(Number);
      const e = {
        chiave, id: "cat." + chiave, nome, primari: prim.split(" ").filter(Boolean), secondari: sec.split(" ").filter(Boolean),
        zone: z, range: [lo, hi], inc: +inc, tipo: tipo[0], perLato: tipo.includes("L"), ids: ids.split(" ").filter(Boolean)
      };
      if (rif) { const [k, f] = rif.split("*"); e.rif = { chiave: k, fattore: +f }; }
      // campi di ricerca già pronti
      e.cNome = parole(nome + " " + (extra || ""));
      e.cPrim = parole(e.primari.map(m => MUSCOLI[m][0] + " " + MUSCOLI[m][1]).join(" "));
      e.cSec = parole(e.secondari.map(m => MUSCOLI[m][0] + " " + MUSCOLI[m][1]).join(" "));
      lista.push(e);
    }
    const perId = new Map();
    for (const e of lista) { perId.set(e.id, e); for (const id of e.ids) perId.set(id, e); }
    return { lista, perId };
  }
  // foto: due pose (inizio, fine) da free-exercise-db (github.com/yuhonas/free-exercise-db, pubblico dominio),
  // in img/<nome>-0.jpg e -1.jpg; gli esercizi senza una foto fedele non ne hanno
  const FOTO = Object.fromEntries(`
    squatBil=Barbell_Full_Squat hackSquat=Hack_Squat smithSquat=Smith_Machine_Squat boxSquat=Box_Squat
    frontSquat=Front_Barbell_Squat gobletSquat=Goblet_Squat legPress=Leg_Press legExtension=Leg_Extensions
    bulgari=One_Leg_Barbell_Squat splitSquat=Split_Squat_with_Dumbbells affondiIndietro=Dumbbell_Rear_Lunge affondiCamminati=Bodyweight_Walking_Lunge
    stepUp=Dumbbell_Step_Ups staccoTerra=Barbell_Deadlift trapBar=Trap_Bar_Deadlift staccoRialzo=Rack_Pulls
    rdl=Romanian_Deadlift rdlManubri=Stiff-Legged_Dumbbell_Deadlift goodMorning=Good_Morning hipThrust=Barbell_Hip_Thrust
    gluteBridge=Barbell_Glute_Bridge pullThrough=Pull_Through iper=Hyperextensions_Back_Extensions iperZavorra=Hyperextensions_Back_Extensions
    legCurlSeduto=Seated_Leg_Curl legCurlSdraiato=Lying_Leg_Curls legCurlInPiedi=Standing_Leg_Curl nordicCurl=Natural_Glute_Ham_Raise
    abductor=Thigh_Abductor adductor=Thigh_Adductor kickbackGlutei=One-Legged_Cable_Kickback polpacciMacchina=Standing_Calf_Raises
    polpacciSeduto=Seated_Calf_Raise polpacciLegPress=Calf_Press_On_The_Leg_Press_Machine polpacciSmith=Smith_Machine_Calf_Raise polpacciGradino=Standing_Dumbbell_Calf_Raise
    saltiVerticali=Freehand_Jump_Squat balzi=Standing_Long_Jump boxJump=Front_Box_Jump lancioPallaMedica=Backward_Medicine_Ball_Throw pancaManubri=Dumbbell_Bench_Press
    pancaManubriNeutra=Dumbbell_Bench_Press_with_Neutral_Grip pancaBilanciere=Barbell_Bench_Press_-_Medium_Grip floorPress=Dumbbell_Floor_Press pancaStretta=Close-Grip_Barbell_Bench_Press
    inclinata30=Incline_Dumbbell_Press inclinata45=Incline_Dumbbell_Press inclinataBassa=Incline_Dumbbell_Press inclinataBilanciere=Barbell_Incline_Bench_Press_-_Medium_Grip
    chestPress=Machine_Bench_Press chestPressInclinata=Leverage_Incline_Chest_Press crociCaviBasso=Low_Cable_Crossover crociCaviAlto=Cable_Crossover
    crociInclinate=Incline_Dumbbell_Flyes crociPiana=Dumbbell_Flyes pecDeck=Butterfly piegamenti=Pushups
    dipParallele=Dips_-_Chest_Version dipsPanca=Bench_Dips trazioni=Pullups trazioniNegative=Pullups
    trazioniNeutra=V-Bar_Pullup trazioniSupina=Chin-Up trazioniAssistite=Band_Assisted_Pull-Up trazioniPiedi=Inverted_Row
    latMachine=Wide-Grip_Lat_Pulldown latNeutra=V-Bar_Pulldown latUnBraccio=One_Arm_Lat_Pulldown pulloverCavo=Rope_Straight-Arm_Pulldown
    pulleyBasso=Seated_Cable_Rows pulleyLargo=Seated_Cable_Rows rematoreManubrio=One-Arm_Dumbbell_Row rematorePetto=Dumbbell_Incline_Row
    rematoreCavo=Seated_One-arm_Cable_Pulley_Rows rematoreMacchina=Leverage_Iso_Row rematoreBilanciere=Bent_Over_Barbell_Row tBar=T-Bar_Row_with_Handle
    scrollateManubri=Dumbbell_Shrug scrollateBilanciere=Barbell_Shrug scrollateCavo=Cable_Shrugs lateraliManubri=Side_Lateral_Raise
    lateraliScapola=Side_Lateral_Raise lateraliCavo=Cable_Seated_Lateral_Raise lateraliSeduto=Seated_Side_Lateral_Raise alzateFrontali=Front_Dumbbell_Raise
    military=Dumbbell_Shoulder_Press militaryInPiedi=Dumbbell_Shoulder_Press militaryNeutra=Dumbbell_Shoulder_Press spinta75=Dumbbell_Shoulder_Press
    arnold=Arnold_Dumbbell_Press lentoAvanti=Standing_Military_Press shoulderPressMacchina=Machine_Shoulder_Military_Press tirateMento=Upright_Barbell_Row
    crociInvCavi=Cable_Rear_Delt_Fly crociInvMacchina=Reverse_Machine_Flyes alzatePosteriori=Lying_Rear_Delt_Raise facePull=Face_Pull
    pullApart=Band_Pull_Apart rotazioniCavi=External_Rotation_with_Cable rotazioniFianco=External_Rotation rotazioniElastico=External_Rotation_with_Band
    curlRotazione=Dumbbell_Alternate_Bicep_Curl curlCavi=Standing_Biceps_Cable_Curl curlCorda=Cable_Hammer_Curls_-_Rope_Attachment curlMartello=Hammer_Curls
    curlBilanciere=Barbell_Curl curlEZ=EZ-Bar_Curl curlMacchina=Machine_Bicep_Curl curlScott=Preacher_Curl
    curlInclinato=Incline_Dumbbell_Curl curlConcentrato=Concentration_Curls curlInverso=Reverse_Barbell_Curl flessioniPolso=Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench
    tricipitiSopraTesta=Cable_Rope_Overhead_Triceps_Extension estensioniManubrio=Standing_Dumbbell_Triceps_Extension frenchPressInclinata=Lying_Dumbbell_Tricep_Extension frenchPressEZ=EZ-Bar_Skullcrusher
    pushBarra=Triceps_Pushdown pushCorda=Triceps_Pushdown_-_Rope_Attachment tricipitiMacchina=Dip_Machine kneeRaise=Hanging_Leg_Raise
    sediaRomana=Knee_Hip_Raise_On_Parallel_Bars crunchCavi=Cable_Crunch crunchMacchina=Ab_Crunch_Machine crunchInverso=Reverse_Crunch
    crunchTerra=Crunches legRaise=Flat_Bench_Lying_Leg_Raise deadBug=Dead_Bug pallof=Pallof_Press
    pallofGinocchio=Pallof_Press plank=Plank plankLaterale=Side_Bridge abWheel=Ab_Roller
    woodchopper=Standing_Cable_Wood_Chop
  `.trim().split(/\s+/).map(x => x.split("=")));
  const CAT = costruisci(RIGHE);
  for (const e of CAT.lista) e.foto = FOTO[e.chiave] || null;
  const tutti = () => CAT.lista;
  // l'esercizio del catalogo a cui appartiene un id (programma, alternativa o "cat.*")
  const di = id => CAT.perId.get(id) || null;

  // ---------- ricerca ----------
  // Ogni parola cercata deve trovare qualcosa (nome, muscolo, attrezzo); se nessun esercizio
  // le trova tutte, si mostrano quelli che ne trovano di più (parziale: true).
  function cerca(testo, opz) {
    const q = parole(testo);
    const base = (opz && opz.lista) || CAT.lista;
    if (!q.length) return { risultati: base.slice(), parziale: false };
    const punti = e => q.map(t => Math.max(
      ...e.cNome.map(x => somiglia(t, x) * 1.2),
      ...e.cPrim.map(x => somiglia(t, x)),
      ...e.cSec.map(x => somiglia(t, x) * 0.35), 0));
    const val = base.map(e => { const p = punti(e); return { e, trovate: p.filter(x => x > 0).length, tot: p.reduce((a, x) => a + x, 0) }; });
    const ordina = (a, b) => b.trovate - a.trovate || b.tot - a.tot || a.e.nome.localeCompare(b.e.nome);
    const tutte = val.filter(v => v.trovate === q.length).sort(ordina);
    if (tutte.length) return { risultati: tutte.map(v => v.e), parziale: false };
    return { risultati: val.filter(v => v.trovate > 0).sort(ordina).slice(0, 25).map(v => v.e), parziale: true };
  }

  // ---------- dolori ----------
  // Dal testo libero alle zone ("ginocchio") e ai muscoli ("m:bicipiti") da non caricare oggi.
  function doloriDaTesto(testo) {
    const out = new Set();
    for (const t of parole(testo)) {
      const zona = Object.keys(ZONE).find(k => parole(ZONE[k][2]).some(x => somiglia(t, x) >= 1.5 && (t.length >= 4 || t === x)));
      if (zona) { out.add(zona); continue; }
      if (GENERICHE.has(t) || [...GENERICHE].some(g => radice(g) === t)) continue;
      for (const m of Object.keys(MUSCOLI)) if (m !== "potenza" && parole(MUSCOLI[m][0] + " " + MUSCOLI[m][1]).filter(x => !GENERICHE.has(x) && ![...GENERICHE].some(g => radice(g) === x)).some(x => somiglia(t, x) >= 2)) out.add("m:" + m);
    }
    return [...out];
  }
  // 0 = non tocca, 1 = carica un po', 2 = carica molto (da evitare oggi)
  function rischio(e, dolori) {
    if (!e || !dolori || !dolori.length) return 0;
    let r = 0;
    for (const d of dolori) {
      if (d.startsWith("m:")) { const m = d.slice(2); r = Math.max(r, e.primari.includes(m) ? 2 : e.secondari.includes(m) ? 1 : 0); }
      else r = Math.max(r, e.zone[d] || 0);
    }
    return r;
  }
  function nomeDolore(d) { return d.startsWith("m:") ? (MUSCOLI[d.slice(2)] || [d])[0].toLowerCase() : (ZONE[d] || [d])[0].toLowerCase(); }

  // ---------- muscoli e volume ----------
  // serie per muscolo: 1 per i primari, 0,5 per i secondari
  function aggiungiSerie(acc, e, n) {
    if (!e || !n) return acc;
    for (const m of e.primari) acc[m] = (acc[m] || 0) + n;
    for (const m of e.secondari) acc[m] = (acc[m] || 0) + n / 2;
    return acc;
  }
  const serieDiPiano = p => (p ? p.esercizi.reduce((acc, x) => aggiungiSerie(acc, di(x.def.id), x.rip.length), {}) : {});
  // Settimana di oggi: serie per muscolo previste dal programma (A, B, C), già fatte, ancora in
  // programma nelle sedute che mancano, e quelle della seduta di oggi. mancano = programma − il resto.
  function volumeSettimana(P, M, storico, data, oggiEs, lettera) {
    const w = M.settimanaDi(P, data);
    if (!w) return null;
    const lun = M.lunediDi(data);
    const programma = {}, fatte = {}, previste = {}, oggi = {};
    const fatteL = new Set();
    for (const s of storico) {
      if (s.iniziale || s.data < lun || s.data > data) continue;
      fatteL.add(s.seduta);
      for (const [id, es] of Object.entries(s.esercizi || {})) aggiungiSerie(fatte, di(id), M.fatte(es).length);
    }
    for (const l of P.libera ? Object.keys(P.sedute) : ["A", "B", "C"]) {
      const p = M.pianoSeduta(P, l, data, storico, {});
      const v = serieDiPiano(p);
      for (const m of Object.keys(v)) programma[m] = (programma[m] || 0) + v[m];
      if (l !== lettera && !fatteL.has(l)) for (const m of Object.keys(v)) previste[m] = (previste[m] || 0) + v[m];
    }
    for (const x of oggiEs || []) aggiungiSerie(oggi, di(x.id), x.serie);
    const mancano = {};
    for (const m of Object.keys(programma)) {
      const d = programma[m] - (fatte[m] || 0) - (previste[m] || 0) - (oggi[m] || 0);
      if (d >= 1) mancano[m] = Math.round(d);
    }
    return { programma, fatte, previste, oggi, mancano };
  }

  // ---------- sostituti ----------
  // Esercizi con cui sostituire `orig`, dal più adatto: stesso muscolo principale, non carica
  // la zona che fa male, carichi già noti, muscoli rimasti indietro nella settimana, alternative
  // già scelte dal coach. Quelli che caricano molto la zona dolente restano fuori.
  // ctx: { dolori, esclusi: Set di chiavi, curati: Set di chiavi, conStoria: e => bool, mancano }
  function sostituti(orig, ctx) {
    ctx = ctx || {};
    const out = [];
    for (const e of CAT.lista) {
      if (orig && e === orig) continue;
      if (ctx.esclusi && ctx.esclusi.has(e.chiave)) continue;
      if (e.tipo === "s" && (!orig || orig.tipo !== "s")) continue;
      const r = rischio(e, ctx.dolori);
      if (r >= 2) continue;
      let p = 0;
      if (orig) {
        const comuni = e.primari.filter(m => orig.primari.includes(m)).length;
        if (comuni) {
          p += 8 + 6 * comuni / new Set([...e.primari, ...orig.primari]).size;
          if (e.primari[0] === orig.primari[0]) p += 2;
        } else if (e.primari.some(m => orig.secondari.includes(m)) || e.secondari.some(m => orig.primari.includes(m))) p += 3;
        if (e.tipo === orig.tipo) p += 1;
        p -= Math.min(4, Math.abs(e.range[0] - orig.range[0]) / 2);
      }
      if (r === 1) p -= 4;
      if (ctx.curati && ctx.curati.has(e.chiave)) p += 4;
      if (ctx.conStoria && ctx.conStoria(e)) p += 2;
      if (ctx.mancano) p += Math.min(4, Math.max(0, ...e.primari.map(m => (ctx.mancano[m] || 0) / 2)));
      out.push({ e, punti: p, rischio: r });
    }
    return out.sort((a, b) => b.punti - a.punti || a.e.nome.localeCompare(b.e.nome));
  }
  const stessoMuscolo = (a, b) => !!(a && b && a.primari.some(m => b.primari.includes(m)));

  // ---------- seduta e dolori ----------
  // Per ogni esercizio non ancora iniziato che carica la zona: cosa proporre.
  // voci: [{ id, alPostoDi, nome, serie, iniziato }]. Scelta: chiave del sostituto, "salta" o "tieni".
  // ctx come per sostituti, più curatiDi(voce) → Set di chiavi delle alternative di quella voce.
  function propostaDolore(voci, dolori, ctx) {
    const out = [];
    const esclusi = new Set(voci.map(v => (di(v.id) || {}).chiave).filter(Boolean));
    for (const v of voci) {
      if (v.iniziato) continue;
      const e = di(v.id);
      const r = rischio(e, dolori);
      if (!r) continue;
      const orig = di(v.alPostoDi || v.id) || e;
      const curati = ctx.curatiDi ? ctx.curatiDi(v) : ctx.curati;
      const opzioni = sostituti(orig, Object.assign({}, ctx, { dolori, esclusi, curati })).filter(o => (o.rischio === 0 || r === 2) && o.punti >= 3).slice(0, 6);
      const buono = opzioni.find(o => o.rischio === 0 && stessoMuscolo(o.e, orig));
      out.push({ id: v.id, nome: v.nome, serie: v.serie, livello: r, opzioni, scelta: r === 1 ? "tieni" : buono ? buono.e.chiave : "salta" });
    }
    return out;
  }
  // Serie tolte senza un sostituto: esercizi sicuri per i muscoli rimasti indietro nella
  // settimana, poi per quelli prioritari. Al massimo 3.
  function riempitivi(dolori, ctx) {
    ctx = ctx || {};
    const mancano = ctx.mancano || {};
    const usati = new Set();
    const out = [];
    const muscoli = Object.keys(mancano).filter(m => m !== "potenza").sort((a, b) => mancano[b] - mancano[a]).concat(PRIORITA);
    for (const m of muscoli) {
      if (out.length >= 3 || usati.has(m)) continue;
      const c = sostituti(null, Object.assign({}, ctx, { dolori })).find(o => o.rischio === 0 && o.e.primari[0] === m && o.e.tipo !== "s" && !out.some(x => x.e === o.e));
      if (!c) continue;
      usati.add(m);
      out.push({ e: c.e, muscolo: m, mancano: mancano[m] || 0, serie: Math.max(2, Math.min(3, mancano[m] || 2)) });
    }
    return out;
  }
  // Quanto una seduta del programma carica le zone dolenti: serie a rischio 2 sul totale.
  function impatto(piano, dolori) {
    let tot = 0, rosse = 0;
    const nomi = [];
    for (const x of piano ? piano.esercizi : []) {
      const n = x.rip.length; tot += n;
      if (rischio(di(x.def.id), dolori) >= 2) { rosse += n; nomi.push(x.def.nome); }
    }
    return { quota: tot ? rosse / tot : 0, nomi, esercizi: piano ? piano.esercizi.length : 0 };
  }

  const Catalogo = { MUSCOLI, ZONE, PRIORITA, tutti, di, cerca, norm, parole, doloriDaTesto, rischio, nomeDolore, aggiungiSerie, volumeSettimana, sostituti, stessoMuscolo, propostaDolore, riempitivi, impatto };
  if (typeof module !== "undefined" && module.exports) module.exports = Catalogo;
  else root.Catalogo = Catalogo;
})(typeof globalThis !== "undefined" ? globalThis : this);
