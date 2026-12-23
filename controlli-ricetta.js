// controlli-ricetta.js — controlli deterministici sulle righe lette da Gemini.
//
// Gemini riporta, riga per riga, farmaco, numero di confezioni, sigla DPC e
// clausola di non sostituibilita' (campo "righe"), e per la ricetta formato,
// regione ed esenzione (campo "ricetta"). Le DECISIONI le prende questo codice,
// con regole fisse e testate (tests/controlli-ricetta.test.js), non il prompt.
//
// Fonti:
//   • circ. FF.Lig 0107 del 18/11/2026: la sigla DPC appartiene alla riga in coda
//     alla quale, sotto la quale o nel cui campo NOTA e' scritta.
//   • circ. FF.Lig 0047 del 30/04/2024 + DGR Liguria 375/2024: ricetta mista
//     DPC + convenzionata, niente doppio canale.
//   • circ. FF.Lig 0079 del 04/08/2026 + Nota Regione Liguria 0403432 del
//     03/08/2026: confezioni per ricetta SSN (2; 3 con esenzione per patologia,
//     max 60 gg; 6 per antibiotici monodose, fleboclisi, interferone, oppiacei
//     TDL01 su rossa/dematerializzata). La "6 pezzi per 180 gg" e' decaduta.
//   • Disciplinare DPC 2023 (Delibera ALiSa 130/2023, All.1; accordo prorogato al
//     31/05/2027): A.2 clausola di non sostituibilita' con motivazione sintetica
//     (codici 1-4); E.11 rossa di altra regione non dispensabile in DPC, SASN in
//     convenzionata.
//
// Logica pura come canale-eparine.js (da cui usa isEnoxaparina, caricato prima):
// index.html via <script src>, vitest via import.

// "si" | "no" | "illeggibile" da quello che scrive Gemini (anche true/false, "Sì").
function _siNo(v) {
  if (v === true) return 'si';
  if (v === false) return 'no';
  const t = String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  if (t === 'si' || t === 'yes' || t === 'true' || t === 'presente') return 'si';
  if (t === 'no' || t === 'false' || t === 'assente') return 'no';
  return 'illeggibile';
}

function _righe(righe) {
  return (Array.isArray(righe) ? righe : []).filter(r => r && typeof r === 'object');
}

function _isEnox(farmaco) {
  return typeof globalThis.isEnoxaparina === 'function' && globalThis.isEnoxaparina(farmaco);
}

// Numero intero >= 1 oppure null (illeggibile).
function _confezioni(v) {
  const n = typeof v === 'number' ? v : parseInt(String(v == null ? '' : v).trim(), 10);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

// Sigla DPC dell'enoxaparina: 'presente' | 'assente' | 'mista' | 'non_visibile'
// (gli stessi valori che canaleEnoxaparina si aspetta).
// complete: true se Gemini dichiara che tutte le righe di prescrizione sono nella
// foto e leggibili ("righe_complete"); senza, una riga tagliata con la sigla
// sfuggirebbe e "assente" sarebbe sbagliato. index.html passa false se manca.
function siglaDpcDaRighe(righe, { complete = true } = {}) {
  const rr = _righe(righe);
  const enox = rr.filter(r => _isEnox(r.farmaco));
  if (!enox.length) return 'non_visibile'; // riga dell'enoxaparina non letta
  const tutte = rr.map(r => _siNo(r.dpc));
  // Mista provata: almeno una riga leggibile con DPC e una senza.
  if (tutte.includes('si') && tutte.includes('no')) return 'mista';
  const sigleEnox = enox.map(r => _siNo(r.dpc));
  if (sigleEnox.every(s => s === 'si')) return 'presente'; // basta la riga dell'enoxaparina
  if (complete === true && tutte.every(s => s === 'no')) return 'assente'; // serve leggere tutte le righe
  return 'non_visibile';
}

// Codice di esenzione che alza il limite di confezioni: '' se assente, "non
// esente" o per reddito (E01-E0x: non e' un'esenzione per patologia), 'TDL01' per
// gli oppiacei della terapia del dolore, altrimenti il codice (patologia/rara).
// Accetta solo valori con l'aspetto di un codice (lettere e cifre, 2-8 caratteri,
// almeno una cifra): "nessuna esenzione", "NON_ESENTE", "N.", "null" non lo sono.
// Piu' codici ("048/E01", "013, 048"): vale TDL01 se c'e', altrimenti il primo
// codice di patologia; quelli per reddito (E0x) non contano.
function _codiceEsenzione(parte) {
  const t = parte.replace(/["'\s._\-]/g, '');
  if (/^TDL0?1$/.test(t)) return 'TDL01'; // anche "TDL 1"
  if (/^(NON|NESSUN|NULL|NONE)/.test(t) || t.includes('ESENT')) return '';
  if (!/^[A-Z0-9]{2,8}$/.test(t) || !/\d/.test(t)) return '';
  if (/^E\d{2}$/.test(t)) return ''; // reddito, non patologia
  return t;
}
// v: elenco di codici (schema: "esenzione": ["048", "E01"]) oppure testo libero
// (modelli di riserva). Separatori tra codici: / , + ; | ; dentro un gruppo spazi
// e trattini separano, ma un prefisso di sole lettere seguito da cifre si riunisce
// ("E 01" -> E01, "RF 0280" -> RF0280, "T.D.L. 01" -> TDL01).
function _esenzione(v) {
  const testo = (Array.isArray(v) ? v.join(',') : String(v == null ? '' : v)).toUpperCase();
  if (/\bNON[\s_\-]*ESENT|\bNESSUNA[\s_\-]*ESENZ/.test(testo)) return '';
  const codici = [];
  for (const gruppo of testo.split(/[\/,+;|]+/)) {
    const pezzi = gruppo.split(/[\s\-]+/).map(p => p.replace(/["'._]/g, '')).filter(Boolean);
    for (let i = 0; i < pezzi.length; i++) {
      let p = pezzi[i];
      if (/^(ESENZ|ESENT|COD)[A-Z]*$/.test(p)) continue; // etichette: "ESENZIONE 048", "COD. 048"
      if (/^[A-Z]+$/.test(p) && /^\d/.test(pezzi[i + 1] || '')) p += pezzi[++i];
      const c = _codiceEsenzione(p);
      if (c) codici.push(c);
    }
  }
  return codici.includes('TDL01') ? 'TDL01' : (codici[0] || '');
}

const FONTE_CONFEZIONI ='circ. FF.Lig 0079/2026, Nota Regione Liguria 0403432/2026';

// Confezioni per ricetta SSN. Sempre "attenzione": le eccezioni fino a 6
// (antibiotici monodose, fleboclisi, interferone) il codice non le riconosce.
function controlliConfezioni({ righe, esenzione } = {}) {
  const rr = _righe(righe);
  if (!rr.length) return [];
  const pezzi = rr.map(r => _confezioni(r.confezioni));
  if (pezzi.some(p => p === null)) return []; // una riga illeggibile: nessuna conclusione
  const totale = pezzi.reduce((a, b) => a + b, 0);
  const es = _esenzione(esenzione);
  const limite = es === 'TDL01' ? 6 : es ? 3 : 2;
  if (totale <= limite) return [];
  const regola = es === 'TDL01'
    ? 'con esenzione TDL01 (oppiacei per terapia del dolore) su ricetta rossa o dematerializzata il limite è 6 confezioni, entro i 30 giorni di terapia (sul ricalco: le confezioni per 30 giorni)'
    : es
      ? `con esenzione ${es} il limite è 3 confezioni e la prescrizione non può superare i 60 giorni di terapia`
      : 'il limite SSN è 2 confezioni per ricetta (3 con esenzione per patologia o malattia rara)';
  return [{
    campo: 'Numero confezioni',
    stato: 'attenzione',
    note: `${totale} confezioni su questa ricetta: ${regola}. Fino a 6 solo per antibiotici in confezione monodose, medicinali per fleboclisi e interferone per epatite cronica (${FONTE_CONFEZIONI}).`,
  }];
}

// Clausola "non sostituibile" senza motivazione sintetica valida (codici 1-4).
function controlliNonSostituibile({ righe } = {}) {
  const senza = _righe(righe).filter(r =>
    _siNo(r.non_sostituibile) === 'si' && !/^[1-4]$/.test(String(r.motivazione_ns == null ? '' : r.motivazione_ns).trim()));
  if (!senza.length) return [];
  const nomi = senza.map(r => String(r.farmaco || 'farmaco non leggibile').trim()).join(', ');
  return [{
    campo: 'Clausola di non sostituibilità',
    stato: 'attenzione',
    note: `"Non sostituibile" senza la motivazione sintetica (codici 1-4) per: ${nomi}. La clausola deve essere corredata obbligatoriamente da una sintetica motivazione (Disciplinare DPC 2023, Delibera ALiSa 130/2023, punto A.2).`,
  }];
}

// Farmaci con sigla DPC su rossa di altra regione (non dispensabili in DPC) o su
// ricetta SASN (erogati in convenzionata).
function controlliDpcFormato({ righe, formato, regione } = {}) {
  const dpc = _righe(righe).filter(r => _siNo(r.dpc) === 'si');
  if (!dpc.length) return [];
  const nomi = dpc.map(r => String(r.farmaco || '').trim()).filter(Boolean).join(', ') || 'farmaci con sigla DPC';
  const f = String(formato || '').toLowerCase().trim();
  const reg = String(regione || '').toLowerCase().trim();
  if (f === 'rossa' && reg === 'altra') {
    return [{
      campo: 'DPC su ricetta di altra regione',
      stato: 'errore',
      note: `${nomi}: ricetta rossa cartacea di un'altra regione, non dispensabile in DPC (solo la dematerializzata fuori regione lo è). Disciplinare DPC 2023, Delibera ALiSa 130/2023, punto E.11.`,
    }];
  }
  if (f === 'sasn') {
    return [{
      campo: 'DPC su ricetta SASN',
      stato: 'attenzione',
      note: `${nomi}: sulle ricette SASN (personale navigante) i farmaci DPC si erogano in regime convenzionato, non in DPC. Disciplinare DPC 2023, Delibera ALiSa 130/2023, punto E.11.`,
    }];
  }
  return [];
}

// ── Farmaci con regole proprie ────────────────────────────────────────────
// Paxlovid: avviso Federfarma SP 08/08/2024 (solo dematerializzata, DPC, validità
// 5 giorni compresa la data, 1 confezione per ricetta); circ. FF.Lig 0154 e 0163
// del 2025 (confezione estera AIC 700221272).
// Rybelsus: circ. FF.Lig 0016 del 30/01/2026 + Nota Regione Liguria 50839.

function _ggmmaaaa(d) {
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

const _RE_PAXLOVID = /paxlovid|nirmatrelvir/i;
const _RE_RYBELSUS = /rybelsus/i;

// nomi: farmaci del modulo e letti da Gemini (r.farmaci), per quando non ci sono righe.
// Gli errori sono "bloccanti": la ricetta non e' valida per Paxlovid.
function _controlliPaxlovid(righe, ricetta, nomi, { stato, data, oggi }) {
  const pax = righe.filter(r => _RE_PAXLOVID.test(String(r.farmaco || '')));
  if (!pax.length && !nomi.some(n => _RE_PAXLOVID.test(n))) return [];
  const out = [];
  const formato = String(ricetta.formato || '').toLowerCase().trim();
  if (['rossa', 'bianca', 'ricalco'].includes(formato)) {
    out.push({ campo: 'Paxlovid: formato della ricetta', stato: 'errore', bloccante: true,
      note: 'Paxlovid si eroga solo su ricetta dematerializzata del medico: la ricetta cartacea non è valida (avviso Federfarma SP 08/08/2024).' });
  } else if (formato === 'sasn') {
    out.push({ campo: 'Paxlovid: formato della ricetta', stato: 'attenzione',
      note: 'Ricetta SASN: Paxlovid si eroga solo su ricetta dematerializzata, verificare che non sia il modulo cartaceo (avviso Federfarma SP 08/08/2024).' });
  } else if (formato !== 'dematerializzata') {
    out.push({ campo: 'Paxlovid: formato della ricetta', stato: 'attenzione',
      note: 'Formato della ricetta non letto: Paxlovid si eroga solo su ricetta dematerializzata, la cartacea non è valida (avviso Federfarma SP 08/08/2024).' });
  }
  // Una riga con quantita' illeggibile conta almeno 1 confezione.
  const pezzi = pax.map(r => _confezioni(r.confezioni));
  if (pax.length > 1 || pezzi.reduce((a, p) => a + (p === null ? 1 : p), 0) > 1) {
    out.push({ campo: 'Paxlovid: confezioni', stato: 'errore', bloccante: true,
      note: 'Paxlovid: si prescrive e si eroga una confezione per ricetta (avviso Federfarma SP 08/08/2024).' });
  }
  const giorno = typeof globalThis.parseDataRicetta === 'function' ? globalThis.parseDataRicetta(data) : null;
  if (stato !== 'gia-spedita' && giorno === null) {
    out.push({ campo: 'Paxlovid: data di prescrizione e validità', stato: 'attenzione',
      note: 'Data di prescrizione non leggibile: verificare a mano che la ricetta di Paxlovid sia nei 5 giorni di validità, compresa la data di prescrizione (avviso Federfarma SP 08/08/2024).' });
  } else if (stato !== 'gia-spedita' && oggi instanceof Date && !isNaN(oggi)) {
    const scadenza = new Date(Date.UTC(Math.floor(giorno / 10000), Math.floor(giorno / 100) % 100 - 1, giorno % 100 + 4));
    const oggiUtc = Date.UTC(oggi.getFullYear(), oggi.getMonth(), oggi.getDate());
    if (oggiUtc > scadenza.getTime()) {
      out.push({ campo: 'Paxlovid: data di prescrizione e validità', stato: 'errore', bloccante: true,
        note: `Ricetta di Paxlovid scaduta il ${_ggmmaaaa(scadenza)}: vale 5 giorni compresa la data di prescrizione (avviso Federfarma SP 08/08/2024).` });
    }
  }
  out.push({ campo: 'Paxlovid: erogazione', stato: 'info',
    note: 'Si eroga in DPC (fustella sul registro DPC). Confezione estera AIC 700221272: prendere in carico la ricetta sul Sistema TS, stampare il promemoria e annotarvi lotto e scadenza (sostituisce il registro fustelle), riportare lotto e scadenza su GopenDPC, consegnare con il foglietto illustrativo in italiano (circ. FF.Lig 0163/2025).' });
  return out;
}

function _controlliRybelsus(righe, nomi) {
  const ryb = [...righe.map(r => ({ farmaco: r.farmaco })), ...nomi.map(n => ({ farmaco: n }))]
    .filter(r => _RE_RYBELSUS.test(String(r.farmaco || '')));
  if (!ryb.length) return [];
  const out = [{ campo: 'Rybelsus: formulazione', stato: 'info',
    note: 'Erogare il dosaggio effettivamente prescritto, senza sostituzioni, e avvisare il paziente del rischio di sovradosaggio. Equivalenze vecchia → nuova formulazione: 3 mg = 1,5 mg, 7 mg = 4 mg, 14 mg = 9 mg (circ. FF.Lig 0016/2026, Nota Regione Liguria 50839/2026).' }];
  if (ryb.some(r => /(^|[^\d,.])(3|7|14)\s*mg\b/i.test(String(r.farmaco || '')))) {
    out.push({ campo: 'Rybelsus: vecchia formulazione', stato: 'attenzione',
      note: 'Prescritta la vecchia formulazione (3, 7 o 14 mg). Se è esaurita in DPC non sostituire: contattare il medico per una nuova prescrizione; solo se il medico non è raggiungibile, clausola di salvaguardia (erogazione in convenzionata con stampa della notifica di mancanza) e mail all\'ASL con copia della ricetta e della notifica (ASL 5: farter@asl5.liguria.it).' });
  }
  return out;
}

// Controlli sui farmaci con regole proprie. stato = statoRicetta, data = data di
// prescrizione (modulo o foto), oggi = data odierna, farmaciModulo = farmaco del
// modulo e farmaci letti (riconoscimento anche senza righe). Solo ricette SSN.
function controlliFarmaci(r, { tipo, stato, data, oggi, farmaciModulo } = {}) {
  if (!r || typeof r !== 'object' || tipo !== 'ssn') return [];
  const righe = _righe(r.righe);
  const ricetta = r.ricetta && typeof r.ricetta === 'object' ? r.ricetta : {};
  const nomi = (Array.isArray(farmaciModulo) ? farmaciModulo : []).map(n => String(n == null ? '' : n)).filter(Boolean);
  // Elenco DPC della regione della farmacia (dpc-core.js + dpc-liguria.js);
  // l'enoxaparina ha il suo canale (canale-eparine.js).
  const dpc = typeof globalThis.controlliDpc === 'function'
    ? globalThis.controlliDpc({ righe, nomi, ricetta, escludi: _isEnox })
    : [];
  return [..._controlliPaxlovid(righe, ricetta, nomi, { stato, data, oggi }), ..._controlliRybelsus(righe, nomi), ...dpc];
}

// Righe e dati della ricetta da usare: solo da una foto vista. Con foto quelli
// della risposta (righe_complete normalizzato a booleano); senza foto quelli della
// foto precedente ("Correggi e riverifica" rianalizza senza immagini), altrimenti
// vuoti: Gemini non deve ricavarli dai campi del modulo.
function righeDaUsare({ risultato, conFoto, precedenti } = {}) {
  if (!conFoto) return precedenti || { righe: [], ricetta: {} };
  const r = risultato && typeof risultato === 'object' ? risultato : {};
  const ricetta = r.ricetta && typeof r.ricetta === 'object' ? r.ricetta : {};
  return {
    righe: _righe(r.righe),
    ricetta: { ...ricetta, righe_complete: _siNo(ricetta.righe_complete) === 'si' },
  };
}

// Tutti i controlli da aggiungere al risultato. Solo ricette SSN.
function controlliRicetta(r, { tipo } = {}) {
  if (!r || typeof r !== 'object' || tipo !== 'ssn') return [];
  const ricetta = r.ricetta && typeof r.ricetta === 'object' ? r.ricetta : {};
  return [
    ...controlliConfezioni({ righe: r.righe, esenzione: ricetta.esenzione }),
    ...controlliNonSostituibile({ righe: r.righe }),
    ...controlliDpcFormato({ righe: r.righe, formato: ricetta.formato, regione: ricetta.regione }),
  ];
}

// ── Export per browser + Node ────────────────────────────────────────────

const _exportsControlli = { controlliFarmaci, righeDaUsare, siglaDpcDaRighe, controlliConfezioni, controlliNonSostituibile, controlliDpcFormato, controlliRicetta };
Object.assign(globalThis, _exportsControlli);
if (typeof module !== 'undefined' && module.exports) module.exports = _exportsControlli;
