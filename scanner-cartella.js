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
//    letture di seguito).
// La cartella si passa come parametro: test in tests/scanner-cartella.test.js.

const SCAN_INTERVALLO_MS = 1000;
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

// Cancella dalla cartella una scansione gia' caricata. false se non ci riesce.
async function scanCancella(dir, nome) {
  try { await dir.removeEntry(nome); return true; } catch (e) { return false; }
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

const _scanExports = { SCAN_INTERVALLO_MS, SCAN_ATTESA_MAX_MS, scanDisponibile, scanTipoFile, scanInizia, scanControlla, scanSegnaNoto, scanCancella, scanCartellaSalvata, scanSalvaCartella };
Object.assign(globalThis, _scanExports);
if (typeof module !== 'undefined' && module.exports) module.exports = _scanExports;
