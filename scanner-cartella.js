// Scansioni dal PC: l'app legge le immagini che lo scanner salva in una cartella
// scelta dal farmacista (File System Access API, solo Chrome/Edge da computer).
// Una pagina web non puo' comandare lo scanner: la scansione parte dallo scanner
// o dal suo programma, qui si raccoglie il file appena arriva.
//
// Regole di sicurezza:
//  - si caricano solo i file con un nome comparso DOPO l'avvio dell'ascolto: un
//    file gia' presente (magari la ricetta di un altro paziente, anche ancora in
//    scrittura) non si carica e non si cancella mai;
//  - un file si legge solo quando e' completo (stessa dimensione e data in due
//    letture di seguito, e la fine del formato JPG/PNG: scanCompleto);
//  - si cancella solo lo stesso file che si e' letto.
// La cartella si passa come parametro: test in tests/scanner-cartella.test.js.

const SCAN_INTERVALLO_MS = 1000;
const SCAN_ATTESA_HP_MS = 60 * 1000; // dopo "Scansiona ora": poi si avvisa che non e' arrivato nulla
const SCAN_ATTESA_MAX_MS = 5 * 60 * 1000; // senza nuove pagine l'ascolto si ferma

function scanDisponibile(w) {
  const nav = (w && w.navigator) || {};
  // Anche Chrome per Android ha showDirectoryPicker: li' si usa la fotocamera
  const telefono = (nav.userAgentData && nav.userAgentData.mobile) || /Android|iPhone|iPad|Mobile/i.test(nav.userAgent || '');
  return !!(w && typeof w.showDirectoryPicker === 'function' && w.indexedDB && !telefono);
}

// 'immagine' | 'non-supportato' (PDF e TIFF: lo scanner va impostato su JPG) | 'altro'
function scanTipoFile(nome) {
  if (/\.(jpe?g|png)$/i.test(nome)) return 'immagine';
  if (/\.(pdf|tiff?)$/i.test(nome)) return 'non-supportato';
  return 'altro';
}

async function _scanElenco(dir) {
  const file = new Map();
  for await (const h of dir.values()) {
    if (h.kind === 'file' && scanTipoFile(h.name) !== 'altro') file.set(h.name, h);
  }
  return file;
}

// Fotografia iniziale: tutto quello che c'e' gia' e' "noto" e non si carica.
async function scanInizia(dir) {
  const noti = new Set((await _scanElenco(dir)).keys());
  return { noti, visti: new Map(), precedenti: noti.size };
}

// Una lettura della cartella. Restituisce { pronti: [{nome, file}], nonSupportati }.
async function scanControlla(dir, stato) {
  const presenti = await _scanElenco(dir);
  // Un nome sparito (cancellato dopo il caricamento) puo' essere riusato dallo
  // scanner per la pagina dopo: se ricompare e' una scansione nuova.
  for (const n of [...stato.noti]) if (!presenti.has(n)) stato.noti.delete(n);
  for (const n of [...stato.visti.keys()]) if (!presenti.has(n)) stato.visti.delete(n);

  const pronti = [];
  let nonSupportati = 0;
  for (const [nome, h] of presenti) {
    if (stato.noti.has(nome)) continue;
    if (scanTipoFile(nome) === 'non-supportato') { stato.noti.add(nome); nonSupportati++; continue; }
    let file;
    try { file = await h.getFile(); } catch (e) { continue; } // ancora bloccato dallo scanner
    const firma = `${file.size}|${file.lastModified}`;
    if (file.size > 0 && stato.visti.get(nome) === firma) pronti.push({ nome, file });
    else stato.visti.set(nome, firma);
  }
  // In ordine di arrivo: prima il fronte, poi il retro
  pronti.sort((a, b) => a.file.lastModified - b.file.lastModified || a.nome.localeCompare(b.nome, 'it', { numeric: true }));
  return { pronti, nonSupportati };
}

// Il file non va piu' considerato in questa sessione (caricato o illeggibile).
function scanSegnaNoto(stato, nome) {
  stato.noti.add(nome);
  stato.visti.delete(nome);
}

// Una scrittura in rete puo' fermarsi per qualche secondo: dimensione e data
// uguali non bastano. Un JPG finisce con FF D9, un PNG con il blocco IEND
// (lo scanner puo' aggiungere qualche byte dopo: si guarda la coda).
async function scanCompleto(file) {
  const testa = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const coda = new Uint8Array(await file.slice(Math.max(0, file.size - 4096)).arrayBuffer());
  const finisceCon = (...b) => coda.some((_, i) => b.every((x, j) => coda[i + j] === x));
  if (testa[0] === 0xFF && testa[1] === 0xD8) return finisceCon(0xFF, 0xD9);
  if (testa[0] === 0x89 && testa[1] === 0x50) return finisceCon(0x49, 0x45, 0x4E, 0x44);
  return false;
}

// Ci sono scansioni nuove non ancora caricate? (per "Leggi ricetta")
async function scanInArrivo(dir, stato) {
  for (const nome of (await _scanElenco(dir)).keys()) {
    if (scanTipoFile(nome) === 'immagine' && !stato.noti.has(nome)) return true;
  }
  return false;
}

// Cancella dalla cartella una scansione gia' caricata. false se non ci riesce o
// se il file non e' piu' quello letto. Il nome torna subito libero: lo scanner
// puo' riusarlo per il retro prima della prossima lettura della cartella.
async function scanCancella(dir, nome, letto, stato) {
  try {
    if (letto) {
      const ora = await (await dir.getFileHandle(nome)).getFile();
      if (ora.size !== letto.size || ora.lastModified !== letto.lastModified) {
        if (stato) stato.noti.delete(nome); // riscritto intanto: e' un'altra pagina, va riletta
        return false;
      }
    }
    await dir.removeEntry(nome);
    if (stato) stato.noti.delete(nome);
    return true;
  } catch (e) { return false; }
}

// false solo se il file non c'e' piu' (preso da un'altra postazione)
async function scanPresente(dir, nome) {
  try { await dir.getFileHandle(nome); return true; } catch (e) { return e.name !== 'NotFoundError'; }
}

// Una sola finestra dell'app in ascolto per volta su questo PC. Restituisce la
// funzione che libera il posto, oppure null se e' occupato da un'altra finestra.
function scanPrenota() {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise(resolve => {
    navigator.locks.request('verifica-ricetta-scanner', { signal: AbortSignal.timeout(1000) },
      () => new Promise(libera => resolve(libera))).catch(() => resolve(null));
  });
}

// ── Cartella ricordata sul dispositivo (IndexedDB: localStorage non basta) ──

function _scanDb(modo, azione) {
  return new Promise((resolve, reject) => {
    const apri = indexedDB.open('verifica-ricetta-scanner', 1);
    apri.onupgradeneeded = () => apri.result.createObjectStore('cartella');
    apri.onerror = () => reject(apri.error);
    apri.onsuccess = () => {
      const db = apri.result;
      const tx = db.transaction('cartella', modo);
      const r = azione(tx.objectStore('cartella'));
      tx.oncomplete = () => { db.close(); resolve(r.result); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}
function scanCartellaSalvata() { return _scanDb('readonly', s => s.get('dir')); }
function scanSalvaCartella(dir) { return _scanDb('readwrite', s => s.put(dir, 'dir')); }

// ── Export per browser + Node ────────────────────────────────────────────

const _scanExports = { SCAN_INTERVALLO_MS, SCAN_ATTESA_HP_MS, SCAN_ATTESA_MAX_MS, scanDisponibile, scanTipoFile, scanInizia, scanControlla, scanSegnaNoto, scanCompleto, scanInArrivo, scanCancella, scanPresente, scanPrenota, scanCartellaSalvata, scanSalvaCartella };
Object.assign(globalThis, _scanExports);
if (typeof module !== 'undefined' && module.exports) module.exports = _scanExports;
