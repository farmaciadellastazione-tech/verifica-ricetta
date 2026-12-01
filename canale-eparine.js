// canale-eparine.js — canale di erogazione dell'enoxaparina (DPC o convenzionata).
//
// Fonti: circ. Federfarma Liguria FF.Lig 0100 del 23/10/2026 (allegata la nota
// Regione Liguria Prot-2026-0524156 del 21/10/2026), FF.Lig 0105 del 13/11/2026 e
// FF.Lig 0107 del 18/11/2026 (allegata la nota Regione Prot-2026-0573324).
//   • Ricette SSN redatte fino al 15/11/2026 → DPC, entro i 30 gg di validità.
//   • Dal 16/11/2026: sigla "DPC" sulla riga dell'enoxaparina (indicazione A-PHT, profilassi
//     TVP in chirurgia generale/ortopedica) → DPC; nessuna sigla → convenzionata.
//     La sigla può stare in coda o sotto la riga del farmaco oppure nel campo
//     della nota AIFA (circ. 0107); la scritta stampata "contiene farmaci in DPC
//     nella regione di prescrizione" non conta.
//   • Biosimilari: il marchio prescritto non si sostituisce; con il solo principio
//     attivo il farmacista può fornire un analogo.
// Riguarda SOLO l'enoxaparina: le altre EBPM non sono citate dalle circolari.
//
// Logica pura, come fofi-match.js: caricata da index.html via <script src> e dai
// test vitest via import. La decisione la prende questo codice, non Gemini.

const DATA_NUOVE_REGOLE = 20261116; // yyyymmdd: dal 16/11/2026 conta la sigla DPC

// Marchi citati dalla circolare 0100 ("Rovi" compare come "Enoxaparina Rovi").
const MARCHI_ENOXAPARINA = ['inhixa', 'clexane', 'ghemaxan', 'rovinadil', 'rovi'];

function _parole(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/).filter(Boolean);
}

function _haMarchio(farmaco) {
  return _parole(farmaco).some(w => MARCHI_ENOXAPARINA.includes(w));
}

function isEnoxaparina(farmaco) {
  const w = _parole(farmaco);
  return w.some(x => x.startsWith('enoxaparin')) || _haMarchio(farmaco);
}

// 'yyyy-mm-dd' (campo data del modulo) oppure 'dd/mm/yyyy', 'dd-mm-yy', 'dd.mm.yyyy'
// (letta dalla foto) → numero yyyymmdd; null se assente o non valida.
function parseDataRicetta(s) {
  const t = String(s || '').trim();
  let y, m, d, r;
  if ((r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/))) {
    [d, m, y] = [+r[1], +r[2], +r[3]];
    if (y < 100) y += 2000;
  } else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // es. 31/11
  return y * 10000 + m * 100 + d;
}

// farmaci: nomi letti dalla foto e/o digitati; tipo: tipoSelezionato;
// data: data di redazione; siglaDpc: 'presente' | 'assente' (riga dell'enoxaparina
// e suo campo note visibili, nessuna sigla né in coda/sotto la riga né nel campo
// note: un campo note vuoto da solo NON basta, circ. 0107) | 'non_visibile'.
// Restituisce null se il riquadro non serve.
function canaleEnoxaparina({ farmaci, tipo, data, siglaDpc } = {}) {
  const enox = (Array.isArray(farmaci) ? farmaci : [farmaci]).filter(isEnoxaparina);
  if (!enox.length || tipo !== 'ssn') return null;

  const sostituzione = enox.some(_haMarchio)
    ? 'Marchio prescritto non sostituibile: è un biosimilare.'
    : 'Prescritto il solo principio attivo: il farmacista può fornire un medicinale analogo (stesso dosaggio, forma e unità posologiche).';

  const giorno = parseDataRicetta(data);
  let canale, motivo;
  if (giorno === null) {
    canale = 'DA_VERIFICARE';
    motivo = 'Data di redazione non leggibile: controllala. Fino al 15/11/2026 → DPC; dal 16/11/2026 decide la sigla "DPC" sulla ricetta (in coda o sotto la riga del farmaco, o nel campo note): conta solo la sigla della riga dell\'enoxaparina.';
  } else if (giorno < DATA_NUOVE_REGOLE) {
    canale = 'DPC';
    motivo = 'Ricetta redatta fino al 15/11/2026: si eroga in DPC (entro i 30 giorni di validità), con o senza sigla.';
  } else if (siglaDpc === 'presente') {
    canale = 'DPC';
    motivo = 'Sigla "DPC" sulla riga dell\'enoxaparina (profilassi TVP in chirurgia generale/ortopedica, A-PHT): ordine su GopenDPC.';
  } else if (siglaDpc === 'assente') {
    canale = 'CONVENZIONATA';
    motivo = 'Nessuna sigla "DPC" sulla ricetta per l\'enoxaparina: né in coda o sotto la riga dell\'enoxaparina né nel suo campo note (un DPC accanto ad altri farmaci non conta). Canale convenzionato, farmaco dal grossista e ticket regionale.';
  } else {
    canale = 'DA_VERIFICARE';
    motivo = 'Canale non determinabile dalla foto: la sigla non si legge, le righe di enoxaparina hanno sigle diverse oppure la riga dell\'enoxaparina non compare nella foto. Cerca la sigla in coda o sotto la riga del farmaco e a destra delle prescrizioni (colonna NOTA del promemoria DEM, stampato o in PDF, o caselle della nota AIFA della ricetta rossa), oppure sulla ricetta a video. Conta solo la sigla della riga dell\'enoxaparina (un DPC accanto a un altro farmaco non vale; con più righe di enoxaparina decidi riga per riga): sigla "DPC" → DPC; nessuna sigla → convenzionata. La scritta "contiene farmaci in DPC nella regione di prescrizione" non conta (circ. FF.Lig 0107).';
  }
  return { canale, motivo, sostituzione };
}

// ── Export per browser + Node ────────────────────────────────────────────

const _exportsEparine = { canaleEnoxaparina, isEnoxaparina, parseDataRicetta };
Object.assign(globalThis, _exportsEparine);
if (typeof module !== 'undefined' && module.exports) module.exports = _exportsEparine;
