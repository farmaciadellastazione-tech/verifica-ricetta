// fofi-avvisi.js — core puro per le segnalazioni che NON arrivano come Excel.
//
// Dal 3/11/2026 l'Ordine dei Farmacisti SP non invia più l'Excel cumulativo:
// manda i PDF delle singole circolari FOFI ("Segnalazione urgente: ...") come
// link rufblob nel corpo mail. In parallelo Federfarma La Spezia inoltra
// segnalazioni singole (furto/smarrimento timbro, falsificazioni) senza numero
// di circolare, con allegato PDF o docx.
//
// Questo modulo NON fa I/O: riceve il testo già estratto (pdftotext / docx XML)
// e ritorna voci FOFI_DB. Estrazione deterministica, nessuna AI.
// Esposto su globalThis (browser) e module.exports (Node), come fofi-xlsx.js.

(function () {

// Tipi F/T/B dalle parole chiave (stessa semantica delle colonne dell'Excel:
// F = falsificazione/furto di ricette, T = timbro/ricettario, B = buoni acquisto).
function tipiDaTesto(s) {
  const x = String(s || '').toLowerCase();
  const t = [];
  if (/falsific|\bfals[ei]\b|\bfalso\b|dubbia autenticit|contraff/.test(x) ||
      /(furt|smarriment)[^;\n]{0,60}\bricett[ae]\b/.test(x)) t.push('F');
  if (/timbr|ricettari/.test(x)) t.push('T');
  if (/buon[oi]\s+(di\s+)?acquisto/.test(x)) t.push('B');
  return t;
}

// Righe pulite: niente bullet, spazi compressi, righe vuote rimosse.
function pulisciRighe(s) {
  return String(s || '').split('\n')
    .map(r => r.replace(/[••\f]/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean).join('\n');
}

// Testo "piatto": gli a capo dentro un paragrafo diventano spazi. Serve perché
// pdftotext di poppler (in CI) spezza le righe come sulla pagina, mentre Xpdf
// (in locale) mette ogni paragrafo su una riga: le regex non devono dipendere
// dall'impaginazione. Restano gli a capo doppi (fine blocco) e quelli prima di
// un bullet, così gli elenchi puntati restano una voce per riga.
function appiattisci(s) {
  return String(s || '').replace(/\f/g, '\n\n')
    .replace(/(?<!\n)[ \t]*\n(?![ \t]*\n)(?![ \t]*[•])[ \t]*/g, ' ');
}

// Oggetto della circolare: dopo "Segnalazione urgente:" fino al numero di
// circolare (solo se chiude la riga: un CAP come 16121 nel testo non conta),
// all'inizio del corpo ("Si informa"), alla data "Roma, gg/mm/aaaa" o a fine blocco.
const FINE_OGGETTO = /(?=\s+(?:1[5-9]\d{3}[ \t]*(?:\n|$)|Si informa|Roma,\s*\d{1,2}\/\d{1,2}\/\d{4}|Circolare n\.|e p\.c\.)|\n\n|$)/;
// Fine del corpo: "Si chiede" maiuscolo a inizio frase (dopo un punto o a capo);
// un "si chiede" minuscolo dentro il testo della segnalazione non conta.
const FINE_CORPO = /(?<=\.)\s+Si chiede\b|\n\s*Si chiede\b/;

// Testo di una circolare FOFI (output pdftotext) -> voce {n,t,tx} o null se la
// circolare non è una segnalazione (corsi, note operative...) o se manca il numero.
// nHint: numero ricavato dal nome file del link ("16132.pdf"), ha la precedenza.
function circolarePdfToEntry(text, nHint) {
  const s = String(text || '').replace(/\r/g, '');
  if (!/Segnalazione\s+urgente/i.test(s)) return null;

  let n = Number.isInteger(nHint) ? nHint : null;
  if (n == null) {
    // Cerca dopo "Circolare n." (se c'è): prima potrebbero esserci CAP o codici.
    const i = s.search(/Circolare n\./i);
    const m = s.slice(Math.max(i, 0)).match(/(?:^|\s)(1[5-9]\d{3})(?=\s|$)/m);
    n = m ? parseInt(m[1], 10) : null;
  }
  if (n == null) return null;

  const flat = appiattisci(s);
  const reOggetto = new RegExp('Segnalazione urgente:\\s*([\\s\\S]*?)' + FINE_OGGETTO.source, 'gi');
  const visti = new Set();
  const oggetti = [...flat.matchAll(reOggetto)].map(m => m[1].trim())
    .filter(o => {
      const k = o.replace(/\.$/, '').toLowerCase();
      if (!o || visti.has(k)) return false;
      visti.add(k);
      return true;
    }).join('\n');

  // Corpo: da "segnalazione relativa" (toglie il preambolo "la scrivente
  // Federazione ha ricevuto...") oppure, se manca, da "Si informa che"; fino a
  // "Si chiede". Senza fine riconoscibile si resta sull'oggetto.
  let tx = oggetti;
  const rel = flat.match(/segnalazione relativa\s+/i);
  const inf = flat.match(/Si informa che\s+/i);
  const inizio = rel || inf;
  if (inizio) {
    const resto = flat.slice(inizio.index + inizio[0].length);
    const fine = resto.search(FINE_CORPO);
    if (fine >= 0) {
      tx = resto.slice(0, fine);
      if (rel) tx = tx.replace(/^(a|al|alla|allo|ai|alle|agli)\b\s*:?\s*/i, '');
    }
  }
  tx = pulisciRighe(tx);

  let t = tipiDaTesto(oggetti);
  if (!t.length) t = tipiDaTesto(tx);
  if (!t.length) t = ['F'];
  return { n, t, tx };
}

// Link ai PDF rufblob nel corpo HTML della mail -> [{url, n}] (n dal nome file
// "16132.pdf" se presente, altrimenti null). Deduplica per URL.
function extractPdfLinks(html) {
  const s = String(html || '').replace(/&amp;/g, '&');
  const out = [];
  const seen = new Set();
  const re = /<a[^>]+href="(https?:\/\/rufblob\.blob\.core\.windows\.net\/[^"]+\.pdf)"[^>]*>([^<]*)</gi;
  let m;
  while ((m = re.exec(s))) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    const num = m[2].match(/\b(1\d{4})\.pdf/i);
    out.push({ url: m[1], n: num ? parseInt(num[1], 10) : null });
  }
  for (const u of s.match(/https?:\/\/rufblob\.blob\.core\.windows\.net\/[^\s"'<>)]+\.pdf/gi) || []) {
    if (!seen.has(u)) { seen.add(u); out.push({ url: u, n: null }); }
  }
  return out;
}

// Oggetto mail Federfarma SP -> è una segnalazione su ricette/timbri di un medico?
// Esclude furti di medicinali, lotti falsificati, riepiloghi.
function isFederfarmaSegnalazione(subject) {
  const s = String(subject || '').toLowerCase();
  if (/lotto|riepilogo|furto (di )?medicinali|farmacia ospedaliera/.test(s)) return false;
  return /furt|smarrim|falsific|\bfals[ei]\b/.test(s) &&
         /\bdr\b|\bdr\.|\bdott|timbr|ricett|\bmedic[oa]\b|\bu\.\s?o\./.test(s);
}

const MAX_TX_FF = 1500; // gli allegati Federfarma possono avere intestazioni lunghe

// Voce senza numero FOFI per un inoltro Federfarma SP. `key` (Message-ID) serve
// a non riaccodarla ai giri successivi; `date` (dd/mm/yyyy) è mostrata in UI.
// Il matching gira su tx e basta un token lungo per dare l'allarme: intestazione
// (data, protocollo, destinatari) e firmatari Federfarma vanno tolti, altrimenti
// un medico che si chiama come un firmatario farebbe scattare il banner.
// Fine del corpo: saluti, firmatari Federfarma, oppure una riga che è SOLO un
// titolo di firma ("Il Direttore Sanitario"). "Il Dirigente Medico dott. Rossi
// ha denunciato…" invece è testo della segnalazione e va tenuto.
// Il taglio vale sul testo intero (non per pagina): le firme a pagina 2 restano fuori.
const FINE_CORPO_FF = /^(cordiali saluti|distinti saluti|il segretario|il presidente)\b|^(il direttore|il dirigente|il responsabile)(\s+(sanitario|generale|medico|f\.?\s?f\.?))?\s*$/i;
const INTESTAZIONE_FF = /^(roma,|uff\.|prot|alle? |ai |agli |a tutte|loro sedi)|registro ufficiale/i;
// Pagina di accompagnamento ATSL ("invio copia smarrimento/furto…"): solo
// intestazioni e destinatari, la segnalazione vera è nelle pagine dopo.
// Per il tx si usa solo la frase ATSL specifica: "massima diffusione" compare
// anche negli avvisi normali e non deve far sparire il testo.
const PAGINA_ACCOMPAGNAMENTO = /invio copia (dello? )?(smarrimento|furto)/i;
const ACCOMPAGNAMENTO_ATSL = /invio copia (dello? )?(smarrimento|furto)|preghiera di massima diffusione/i;
// Residui di carta intestata ATSL/Federfarma: usati SOLO per scartare una
// rilettura dubbia (applicaRiletture), mai per svuotare il tx di una voce nuova.
const RESIDUI_INTESTAZIONE = /bartolomeo|sarzana|federfarma|farmacisti|liguria|massima diffusione/i;

function corpoFederfarma(text) {
  const testo = String(text || '').split('\f')
    .filter(p => !PAGINA_ACCOMPAGNAMENTO.test(p.replace(/\s+/g, ' ')))
    .join('\n');
  const righe = pulisciRighe(testo).split('\n');
  const fine = righe.findIndex(r => FINE_CORPO_FF.test(r));
  return (fine >= 0 ? righe.slice(0, fine) : righe)
    .filter(r => !INTESTAZIONE_FF.test(r))
    .join('\n');
}

// Testo OCR delle scansioni -> campo `ocr`, solo da consultare (pagina Banca
// dati): NON entra nel tx perché le lettere degli ospedali contengono decine di
// nomi estranei (amministrativi, infermieri, direttori) che farebbero scattare
// il banner per qualunque medico omonimo. '' se l'OCR non ha prodotto nulla.
//
// PRIVACY: gli allegati contengono anche i verbali di denuncia (codice fiscale,
// indirizzo, telefono, documento del denunciante) e fofi-db.js è pubblico su
// GitHub Pages. Si tiene SOLO il paragrafo "Oggetto: … Distinti saluti" della
// lettera dell'ospedale (reparto, direttori, evento) e si scarta ogni paragrafo
// che sembri un verbale o contenga dati personali.
const MAX_OCR = 1500;
const BLOCCO_OGGETTO = /oggetto\s*:[\s\S]*?(?=\n\s*(?:distinti|cordiali)\s+saluti|\n\s*oggetto\s*:|$)/gi;
const DATI_PERSONALI = new RegExp([
  /denuncia (?:orale|di (?:smarrimento|furto))|verbale|sottoscritt|dichiaro|matricola/.source,
  /codice fiscale|\bnat[oa] a\b|residente|carta d.?identit|e-?mail|@|\btel\b/.source,
  // l'input è OCR rumoroso: pattern larghi, meglio scartare un paragrafo in più
  /\b(?=[A-Z0-9]{16}\b)(?=(?:[A-Z]*[0-9]){2})[A-Z0-9]{16}\b/.source, // codice fiscale (anche O/0, I/1)
  /\d{6,}/.source,                                      // documenti, matricole, cellulari
  /\b3\d{2}[\s.]?\d{6,7}\b/.source,                     // cellulare con spazio
  /\b0\d{1,3}[\s.\/-]?\d{5,8}\b/.source,                // telefono fisso
  /\b(via|viale|piazza|corso|largo|vico|salita)\s+[^\n,]{2,40}?\s\d{1,4}\b/.source, // indirizzo con civico
].join('|'), 'i');

function testoOcr(text) {
  const pagine = String(text || '').split('\f')
    .filter(p => !ACCOMPAGNAMENTO_ATSL.test(p.replace(/\s+/g, ' ')))
    .join('\n').replace(/\r/g, '');
  const s = (pagine.match(BLOCCO_OGGETTO) || [])
    .map(b => pulisciRighe(b))
    .filter(b => b && !DATI_PERSONALI.test(b))
    .join('\n').slice(0, MAX_OCR);
  return testoInsufficiente(s) ? '' : s;
}

function federfarmaEntry({ subject, text, ocr, date, key }) {
  const sogg = String(subject || '').trim();
  const corpo = corpoFederfarma(text).slice(0, MAX_TX_FF);
  const tx = corpo ? sogg + '\n' + corpo : sogg;
  let t = tipiDaTesto(sogg + '\n' + corpo);
  if (!t.length) t = ['F'];
  const e = { n: null, t, tx, m: [], f: [], src: 'Federfarma SP', d: date || '', k: key || '' };
  const o = testoOcr(ocr);
  if (o) e.ocr = o;
  return e;
}

// ── Avvisi dell'Ordine SP nel corpo mail (dal 12/11/2026) ──
// L'Ordine inoltra anche segnalazioni di singole farmacie ("Segnalazione
// possibile ricetta falsificata"): niente PDF, niente numero di circolare, il
// testo dell'avviso è tra virgolette nel corpo. Le circolari FOFI ("Circolare/i
// FOFI nr. …") e la vecchia mail dell'Excel ("Segnalazioni urgenti FOFI") hanno
// già il loro canale e vanno escluse.
function isAvvisoOrdine(subject) {
  const s = String(subject || '').toLowerCase().replace(/\s+/g, ' ');
  // Risposte dell'Ordine a una mail della farmacia: corrispondenza privata, non avvisi.
  if (/^\s*(re|r|risposta|riscontro)\s*:/.test(s)) return false;
  if (/circolar|segnalazioni urgenti fofi|corso|ecm\b/.test(s)) return false;
  return /segnalaz/.test(s) && /ricett|falsific|timbr|furt|smarrim/.test(s);
}

const MAX_TX_ORDINE = 1500;
// Fine del testo utile: saluti / ringraziamenti oppure, se mancano, firma,
// recapiti e disclaimer dell'Ordine.
const FINE_AVVISO_ORDINE = /[;,.]?\s*(?:ringrazi|cordiali saluti|distinti saluti|si porgono|funzionario|\b(?:tel|cell|pec|mail)\b\s*[:.]?\s*[\w\d]|avvertenza di riservatezza)/i;
// Preambolo dell'Ordine fino ai due punti ("…avviso da parte della Dott.ssa X,
// della Farmacia Y, del quale si prega di prendere buona nota :").
const PREAMBOLO_ORDINE = /^[\s\S]{0,400}?(?:buona nota|seguente avviso|si trasmette[^:]{0,200}|si riceve[^:]{0,200})\s*:\s*/i;
// Testo tra virgolette ("", “”, «»): matchAll scorre le coppie in ordine, così
// non si cattura mai il testo tra la chiusura di una coppia e l'apertura della successiva.
const VIRGOLETTE = /"([^"]*)"|“([^”]*)”|«([^»]*)»/g;
// PRIVACY: iniziali del paziente ("iniziali X. Y.", "Iniziali: X.Y.", "(X. Y.)").
const INIZIALI = /\s*\(?\s*\binizial[ei]\b\s*:?\s*(?:[A-Za-z]\s*\.\s*){1,3}\)?|\s*\(\s*(?:[A-Z]\s*\.\s*){1,3}\)/gi;

// PRIVACY: iniziali scritte subito dopo la persona ("una sua paziente X.Y. avrebbe",
// "Sig.ra XY", mail del 31/12/2026). Solo maiuscole e solo dopo queste parole:
// le iniziali di un medico ("Dott. G.B. Verdi") servono al confronto e restano.
const INIZIALI_PERSONA = /\b(pazient[ei]|assistit[oa]|utente|cliente|signor[ea]?|sig\.?\s?(?:ra|na)?\.?)[\s,:]+((?:[A-Z]\s*\.\s*){1,3}|[A-Z]{2}\b)/gi;
const togliInizialiPersona = s => s
  .replace(INIZIALI_PERSONA, (tutto, chi, iniz) => iniz === iniz.toUpperCase() ? chi + ' ' : tutto)
  .replace(/\s+([,;.])/g, '$1').replace(/ {2,}/g, ' ');
const SALUTO_INIZIALE = /^(?:buongiorno|buonasera|salve)\b[\s,.;:!]*/i;

// Voce senza numero per un avviso dell'Ordine. `text` è il corpo in testo
// semplice. Si tiene SOLO il testo tra virgolette (l'avviso vero): fuori ci
// sono il nome della farmacista segnalante, il funzionario e i recapiti, che
// farebbero scattare il banner per omonimia. PRIVACY: via le iniziali del
// paziente (fofi-db.js è pubblico).
function ordineAvvisoEntry({ subject, text, date, key }) {
  const sogg = String(subject || '').replace(/\s+/g, ' ').trim();
  const corpo = String(text || '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
  // Il passaggio tra virgolette più lungo è l'avviso (quelli brevi sono nomi
  // di farmacie, titoli...). Se è troppo corto si ricade sul corpo.
  const citati = [...corpo.matchAll(VIRGOLETTE)].map(m => (m[1] ?? m[2] ?? m[3]).trim());
  let avviso = citati.sort((a, b) => b.length - a.length)[0] || '';
  if (avviso.length < 40) {
    avviso = corpo.replace(PREAMBOLO_ORDINE, '').replace(/^gent\.?\w*\s*,?\s*/i, '');
    const fine = avviso.search(FINE_AVVISO_ORDINE);
    if (fine >= 0) {
      // senza saluti, prima di "Funzionario"/recapiti c'è il nome del firmatario:
      // via le parole maiuscole dopo l'ultima fine frase (mai dentro una frase,
      // per non togliere il nome di un medico)
      avviso = avviso.slice(0, fine).replace(/([.;:!?])(?:\s+[A-ZÀ-Ý][\wà-ÿ'’]*){1,3}\s*$/, '$1');
    }
  }
  avviso = togliInizialiPersona(avviso.replace(SALUTO_INIZIALE, '').replace(INIZIALI, '')).trim().slice(0, MAX_TX_ORDINE);
  const tx = avviso ? sogg + '\n' + avviso : sogg;
  let t = tipiDaTesto(tx);
  if (!t.length) t = ['F'];
  return { n: null, t, tx, m: [], f: [], src: 'Ordine SP', d: date || '', k: key || '' };
}

// word/document.xml di un .docx -> testo semplice (un paragrafo per riga).
function docxXmlToText(xml) {
  const s = String(xml || '')
    .replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  return pulisciRighe(s);
}

// Giorni trascorsi da una data dd/mm/yyyy (Infinity se non valida).
function giorniDa(dmy, now) {
  const m = String(dmy || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return Infinity;
  const d = Date.UTC(+m[3], +m[2] - 1, +m[1]);
  const oggi = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.floor((oggi - d) / 86400000);
}

// ── OCR dei PDF scansionati ──────────────────────────────────────────────
// I PDF di ATSL inoltrati da Federfarma sono scansioni: pdftotext estrae solo il
// timbro di protocollo ("ATSL.REGISTRO UFFICIALE..."). Sotto questa soglia di
// lettere il testo non è utilizzabile e va riletto con OCR (Tesseract, in CI).
const MIN_LETTERE = 80;

function testoInsufficiente(text) {
  const utile = String(text || '').split('\n')
    .filter(r => !/registro ufficiale/i.test(r)).join(' ');
  return (utile.match(/[a-zà-ù]/gi) || []).length < MIN_LETTERE;
}

// Voce Federfarma già in banca dati ma salvata con solo l'oggetto (allegato
// scansionato, prima dell'OCR): va riletta per recuperare nomi e dettagli.
function serveRilettura(e) {
  if (e.n != null || !e.k || e.ocr) return false;
  return testoInsufficiente(String(e.tx || '').split('\n').slice(1).join('\n'));
}

// Sostituisce tx/t delle voci con la stessa k, solo se il nuovo testo è
// davvero più ricco (un OCR fallito non deve peggiorare la voce).
// Ritorna { db, aggiornate } con db nello stesso ordine.
function applicaRiletture(db, riletture) {
  const perK = new Map(riletture.filter(r => r.k).map(r => [r.k, r]));
  const aggiornate = [];
  const out = db.map(e => {
    const r = e.k && perK.get(e.k);
    if (!r) return e;
    let nuova = e;
    // tx: solo testo vero (pdftotext/docx), più ricco e senza intestazioni
    const corpoNuovo = String(r.tx || '').split('\n').slice(1).join('\n');
    if (r.tx && r.tx.length > e.tx.length &&
        !testoInsufficiente(corpoNuovo) && !RESIDUI_INTESTAZIONE.test(corpoNuovo)) {
      nuova = { ...nuova, tx: r.tx, t: r.t };
    }
    // ocr: testo delle scansioni, solo consultabile (fuori dal matching)
    if (r.ocr && r.ocr.length > String(e.ocr || '').length) nuova = { ...nuova, ocr: r.ocr };
    if (nuova !== e) aggiornate.push(nuova);
    return nuova;
  });
  return { db: out, aggiornate };
}

// La più recente fra due date dd/mm/yyyy (valori non validi ignorati).
function dataPiuRecente(a, b) {
  const k = d => /^\d{2}\/\d{2}\/\d{4}$/.test(d || '') ? d.split('/').reverse().join('') : '';
  if (!k(a)) return k(b) ? b : '';
  if (!k(b)) return a;
  return k(a) >= k(b) ? a : b;
}

const _exports = {
  testoInsufficiente, serveRilettura, applicaRiletture,
  dataPiuRecente, tipiDaTesto, circolarePdfToEntry, extractPdfLinks,
  isFederfarmaSegnalazione, federfarmaEntry, docxXmlToText, giorniDa,
  isAvvisoOrdine, ordineAvvisoEntry,
};
Object.assign(globalThis, _exports);
if (typeof module !== 'undefined' && module.exports) module.exports = _exports;
})();
