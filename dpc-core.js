// dpc-core.js — Distribuzione Per Conto (DPC): elenco REGIONALE e controlli sulle righe.
//
// L'elenco dei farmaci in DPC e' regionale: vale quello della regione in cui si
// trova la farmacia (per noi la Liguria, dati in dpc-liguria.js). Una versione
// dell'app per un'altra regione registra il proprio elenco con registraElencoDpc
// e lo sceglie con REGIONE_FARMACIA: la logica qui sotto non cambia.
//
// Gemini legge le righe (farmaco, AIC, principio attivo, confezioni); se un
// farmaco e' in DPC lo decide questo codice sull'elenco, non il prompt.
//
// Fonti (Liguria):
//   • Elenco A dei farmaci A-PHT in DPC del Centro Unico regionale (ultimo:
//     circ. FF.Lig 0053 del 08/06/2026, in vigore dal 08/06/2026).
//   • Elenco contingentati (circ. FF.Lig 0071 del 06/07/2026, Nota ATSL 0265254):
//     max una confezione per ricetta in DPC; per le altre l'assistito torna dal
//     medico per ricette frazionate.
//   • Ricetta mista DPC + convenzionata: DGR Liguria 375/2024, circ. FF.Lig 0047
//     del 30/04/2024 (niente doppio canale: l'assistito sceglie il farmaco piu'
//     urgente e si eroga solo quello).
//   • Disciplinare DPC 2023 (Delibera ALiSa 130/2023), punto E.11: rossa di altra
//     regione non dispensabile in DPC; SASN in convenzionata.
//
// Logica pura come controlli-ricetta.js: index.html via <script src>, vitest via import.

// ── Normalizzazione dei nomi ─────────────────────────────────────────────
// Parole che non identificano il principio attivo (sali, forme, aggettivi).
// (normalizzate come le parole dei nomi: "cloridrato" -> "cloridrat").
// alfa/beta/delta NON sono qui: interferone beta (Avonex) non e' interferone alfa.
const _PAROLE_VUOTE = new Set([
  'acido', 'insulina', 'umana', 'della', 'delle', 'dei', 'di', 'e', 'a',
  'cloridrato', 'dicloridrato', 'fosfato', 'monoidrato', 'sodico', 'sodio', 'potassico', 'mesilato',
  'maleato', 'besilato', 'succinato', 'tartrato', 'fumarato', 'emifumarato', 'citrato', 'acetato',
  'idrocloruro', 'rilascio', 'prolungato', 'cps', 'cpr', 'associazioni', 'pegilato', 'inibitori',
].map(_parolaDpc));

// Parola normalizzata: minuscole, senza accenti, senza vocale finale (cosi'
// "sitagliptina" = "sitagliptin", "ezetimibe" = "ezetimib").
function _parolaDpc(p) {
  const t = String(p).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return t.length > 4 ? t.replace(/[aeio]$/, '') : t;
}

function _paroleDpc(testo) {
  return String(testo == null ? '' : testo)
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .split(/[^a-z0-9]+/).filter(Boolean).map(_parolaDpc);
}

// Parole significative (senza quelle vuote) di un componente.
function _significative(testo) {
  return _paroleDpc(testo).filter(p => !_PAROLE_VUOTE.has(p) && !/^\d/.test(p));
}

// Componenti di un'associazione: "METFORMINA E SITAGLIPTIN", "ACIDO BEMPEDOICO +
// EZETIMIBE", "LEVODOPA/CARBIDOPA/ENTACAPONE", "RELUGOLIX, ESTRADIOLO E NORETISTERONE".
function componenti(principio) {
  return String(principio == null ? '' : principio)
    .replace(/\([^)]*\)/g, ' ')
    .split(/\s*(?:\+|\/|,|;|\be\b|\bE\b)\s*/)
    .map(c => _significative(c))
    .filter(c => c.length);
}

// Parole della confezione (forma, unita') da non cercare nel nome della riga.
const _PAROLE_CONFEZIONE = new Set([
  'mg', 'mcg', 'ml', 'ui', 'g', 'cpr', 'cps', 'cp', 'penna', 'penne', 'pen', 'sir', 'riv',
  'rp', 'soluzione', 'soluz', 'orale', 'fl', 'prer', 'orod',
].map(_parolaDpc));

// Primo dosaggio del testo, normalizzato: "1,5MG" -> "1.5 mg", "20µg" -> "20 mcg".
function _doseDpc(testo) {
  const m = String(testo == null ? '' : testo).toLowerCase().replace(/[µμ]g/g, 'mcg')
    .match(/(\d+(?:[.,]\d+)?)\s*(mg|mcg|ui|ml|g)(?![a-z])/);
  return m ? `${parseFloat(m[1].replace(',', '.'))} ${m[2]}` : '';
}

// Prima data del testo: gg/mm/aaaa (anche . , -), gg-Mmm-aa (export di Excel) e
// mm/gg/aa quando il secondo numero supera 12. null se non c'e'.
const _MESI_DPC = { jan: 1, gen: 1, feb: 2, mar: 3, apr: 4, may: 5, mag: 5, jun: 6, giu: 6, jul: 7, lug: 7,
  aug: 8, ago: 8, sep: 9, set: 9, oct: 10, ott: 10, nov: 11, dec: 12, dic: 12 };
function _dataDpc(testo) {
  if (testo instanceof Date) return testo;
  const t = String(testo == null ? '' : testo).toLowerCase();
  const anno = a => (a.length === 2 ? 2000 + Number(a) : Number(a));
  let m = t.match(/\b(\d{1,2})[-\s]([a-z]{3})[a-z]*[-\s](\d{2}|\d{4})\b/);
  if (m && _MESI_DPC[m[2]]) return new Date(anno(m[3]), _MESI_DPC[m[2]] - 1, Number(m[1]));
  m = t.match(/\b(\d{1,2})[/.,-](\d{1,2})[/.,-](\d{2}|\d{4})\b/);
  if (!m) return null;
  let g = Number(m[1]), me = Number(m[2]);
  if (me > 12 && g <= 12) [g, me] = [me, g];
  return new Date(anno(m[3]), me - 1, g);
}

// ── Elenchi regionali ────────────────────────────────────────────────────
const _ELENCHI = {};

// Principi attivi scritti nell'elenco con la descrizione ATC invece dei nomi.
const _ALIAS_PRINCIPI = {
  'associazioni': 'clopidogrel + acido acetilsalicilico', // B01AC30, Duoplavin
  'levodopa, inibitori delle decarbossilasi e inibitori delle comt': 'levodopa/carbidopa/entacapone', // N04BA03
};
function _principioVoce(principio) {
  const k = String(principio || '').toLowerCase().replace(/\s+/g, ' ').trim();
  return _ALIAS_PRINCIPI[k] || principio;
}

// elenco: { regione, nome, fonte, aggiornato, vigore, voci: [[aic, principio,
// specialita, stato, nota]], contingentati: { fonte, voci: [{aic|marchio|testo, nome}] } }
// stato: 0 = in distribuzione, 1 = ad esaurimento scorte.
function registraElencoDpc(chiave, elenco) {
  const voci = (elenco.voci || []).map(([aic, principio, specialita, stato, nota]) => ({
    aic: String(aic).padStart(9, '0'),
    principio,
    specialita,
    esaurimento: stato === 1,
    nota: nota || '',
    comp: componenti(_principioVoce(principio)),
    marchio: _marchio(specialita, principio),
    // "esce dalla DPC dal 01/03/2027": fino a quella data resta in elenco
    uscita: stato !== 1 && nota ? _dataDpc(nota) : null,
  }));
  _ELENCHI[chiave] = { ...elenco, voci, perAic: new Map(voci.map(v => [v.aic, v])) };
  return _ELENCHI[chiave];
}

function elencoDpc(chiave) {
  return _ELENCHI[chiave || globalThis.REGIONE_FARMACIA] || null;
}

// Marchio = prima parola della specialita' se non e' il principio attivo
// ("NUSTENDI 28 CPR..." -> nustend; "CLOPIDOGREL TEVA*28CPR" -> nessuno).
function _marchio(specialita, principio) {
  const prima = _paroleDpc(String(specialita || '').split(/[\s*]/)[0])[0] || '';
  if (prima.length < 4 || _PAROLE_VUOTE.has(prima) || /^\d/.test(prima)) return '';
  if (_paroleDpc(principio).includes(prima)) return '';
  return prima;
}

// ── Ricerca di un farmaco nell'elenco ────────────────────────────────────
function _aicDaRiga(riga) {
  const diretto = String(riga.aic == null ? '' : riga.aic).replace(/\D/g, '');
  if (diretto.length >= 8 && diretto.length <= 9) return diretto.padStart(9, '0');
  const m = String(riga.farmaco || '').match(/(?:^|\D)(\d{9})(?:\D|$)/);
  return m ? m[1] : '';
}

// Ogni componente della voce e' coperto da parole del testo.
function _copre(comp, parole) {
  return comp.every(c => c.every(p => parole.includes(p)));
}

// Stessa associazione: ogni componente della riga trova un componente della voce
// e viceversa (cosi' "X + pioglitazone" non diventa "pioglitazone").
function _stessoPrincipio(compRiga, compVoce) {
  const uguale = (a, b) => a.every(p => b.includes(p)) || b.every(p => a.includes(p));
  return compRiga.length === compVoce.length
    && compRiga.every(a => compVoce.some(b => uguale(a, b)))
    && compVoce.every(b => compRiga.some(a => uguale(a, b)));
}

// Esito: null se non in elenco, altrimenti
// { livello: 'aic'|'marchio'|'principio', voci: [...voci trovate], principio,
//   esaurimento, inDistribuzione }
// La DPC va per principio attivo (anche altri marchi in lista di trasparenza):
// esaurimento = true se TUTTE le voci dello stesso principio attivo sono ad
// esaurimento scorte (Jardiance: empagliflozin passato in fascia A); per Xarelto
// ad esaurimento ma rivaroxaban generico in distribuzione resta in DPC.
// inDistribuzione: le voci in distribuzione dello stesso principio attivo.
function cercaDpc(riga, elenco) {
  const tutte = elenco || elencoDpc();
  if (!tutte || !riga) return null;
  const oggi = new Date();
  const attiva = v => !v.uscita || v.uscita > oggi;
  const el = tutte.voci.every(attiva) ? tutte : { ...tutte, voci: tutte.voci.filter(attiva) };
  const r = typeof riga === 'string' ? { farmaco: riga } : riga;
  const esito = (livello, voci) => {
    if (!voci.length) return null;
    const stesso = el.voci.filter(v => voci.some(t => t === v || _stessoPrincipio(t.comp, v.comp)));
    const inDistribuzione = stesso.filter(v => !v.esaurimento);
    return { livello, voci, principio: voci[0].principio, esaurimento: !inDistribuzione.length, inDistribuzione };
  };

  const aic = _aicDaRiga(r);
  if (aic && el.perAic.has(aic) && attiva(el.perAic.get(aic))) return esito('aic', [el.perAic.get(aic)]);

  const parole = _paroleDpc(r.farmaco);
  const perMarchio = el.voci.filter(v => v.marchio && parole.includes(v.marchio));
  if (perMarchio.length) return esito('marchio', perMarchio);

  const compRiga = componenti(r.principio_attivo);
  if (compRiga.length) {
    const voci = el.voci.filter(v => v.comp.length && _stessoPrincipio(compRiga, v.comp));
    if (voci.length) return esito('principio', voci);
  }
  // Principio attivo scritto nel nome della riga ("APIXABAN TEVA*60CPR"): vince
  // l'associazione piu' lunga contenuta nel testo.
  const nelTesto = el.voci.filter(v => v.comp.length && _copre(v.comp, parole));
  if (!nelTesto.length) return null;
  const max = Math.max(...nelTesto.map(v => v.comp.length));
  return esito('principio', nelTesto.filter(v => v.comp.length === max));
}

// Confezione contingentata (max 1 per ricetta in DPC): per AIC, per marchio con
// un solo AIC in elenco (Nustendi, Campral), per descrizione (clozapina 100 mg,
// tutti i marchi, cercata anche nel principio attivo: Leponex) o, senza AIC
// (rosse cartacee), per nome e dosaggio della confezione ("Ozempic 1 mg").
function contingentato(riga, elenco) {
  const el = elenco || elencoDpc();
  const cont = el && el.contingentati;
  if (!cont || !riga) return null;
  const r = typeof riga === 'string' ? { farmaco: riga } : riga;
  const aic = _aicDaRiga(r);
  const testo = `${r.principio_attivo || ''} ${r.farmaco || ''}`.toLowerCase();
  const parole = _paroleDpc(r.farmaco);
  const dose = _doseDpc(r.farmaco);
  const perNome = v => {
    const nome = _paroleDpc(v.nome).filter(p => !/^\d/.test(p) && !_PAROLE_CONFEZIONE.has(p) && !_PAROLE_VUOTE.has(p));
    const d = _doseDpc(v.nome);
    return nome.length > 0 && d !== '' && d === dose && nome.every(p => parole.includes(p));
  };
  return (cont.voci || []).find(v =>
    (v.aic && aic === v.aic)
    || (v.marchio && parole.includes(_parolaDpc(v.marchio)))
    || (v.testo && new RegExp(v.testo, 'i').test(testo))
    || (v.aic && !v.marchio && !v.testo && !aic && perNome(v))) || null;
}

// ── Controlli sulle righe ────────────────────────────────────────────────
function _confezioniDpc(v) {
  const n = typeof v === 'number' ? v : parseInt(String(v == null ? '' : v).trim(), 10);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function _siNoDpc(v) {
  if (v === true) return 'si';
  const t = String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  return t === 'si' || t === 'yes' || t === 'true' ? 'si' : '';
}

function _nomeRiga(r) {
  return String(r.farmaco || '').replace(/\s+/g, ' ').trim() || 'farmaco non leggibile';
}

// Le specialita' in elenco da mostrare quando la confezione non e' certa.
function _esempi(voci) {
  const nomi = [...new Set(voci.map(v => v.specialita.replace(/\s+/g, ' ').trim()))];
  return nomi.slice(0, 3).join('; ') + (nomi.length > 3 ? ` e altre ${nomi.length - 3}` : '');
}

// righe: le righe lette da Gemini; nomi: farmaci del modulo/letti, usati solo se
// non ci sono righe (nessun controllo su confezioni o ricetta mista).
// escludi(farmaco): true per i farmaci con un controllo proprio (enoxaparina).
function controlliDpc({ righe, nomi, ricetta, elenco, escludi } = {}) {
  const el = elenco || elencoDpc();
  if (!el) return [];
  const fuori = typeof escludi === 'function' ? escludi : () => false;
  const rr = (Array.isArray(righe) ? righe : []).filter(r => r && typeof r === 'object');
  const daRighe = rr.length > 0;
  const lista = daRighe
    ? rr
    : [...new Set((Array.isArray(nomi) ? nomi : []).map(n => String(n == null ? '' : n).trim()).filter(Boolean))].map(farmaco => ({ farmaco }));
  const esami = lista.filter(r => !fuori(r.farmaco)).map(r => ({ r, dpc: cercaDpc(r, el), cont: contingentato(r, el) }));
  const inDpc = esami.filter(e => e.dpc);
  if (!inDpc.length) return [];

  const fonte = `${el.nome} ${el.regione}, agg. ${el.aggiornato}, in vigore dal ${el.vigore}`;
  const f = String((ricetta && ricetta.formato) || '').toLowerCase().trim();
  const reg = String((ricetta && ricetta.regione) || '').toLowerCase().trim();
  const out = [];

  // Canale: rossa di altra regione e SASN (le righe con la sigla DPC scritta le
  // segnala gia' controlliDpcFormato).
  const senzaSigla = inDpc.filter(e => _siNoDpc(e.r.dpc) !== 'si');
  if (f === 'rossa' && reg === 'altra') {
    // errore solo se la confezione e' certamente in elenco (AIC o marchio, non ad
    // esaurimento); riconosciuta dal solo principio attivo: da verificare.
    const certi = senzaSigla.filter(e => e.dpc.livello !== 'principio' && !e.dpc.esaurimento);
    const incerti = senzaSigla.filter(e => !certi.includes(e));
    if (certi.length) out.push({ campo: 'DPC su ricetta di altra regione', stato: 'errore',
      note: `${certi.map(e => _nomeRiga(e.r)).join(', ')}: farmaco in DPC (${fonte}) su ricetta rossa cartacea di un'altra regione, non dispensabile in DPC (solo la dematerializzata fuori regione lo è). Disciplinare DPC 2023, Delibera ALiSa 130/2023, punto E.11.` });
    if (incerti.length) out.push({ campo: 'DPC su ricetta di altra regione', stato: 'attenzione',
      note: `${incerti.map(e => _nomeRiga(e.r)).join(', ')}: principio attivo in DPC (${fonte}), ma la confezione prescritta potrebbe non esserlo (riconosciuta dal solo principio attivo o ad esaurimento scorte): verificare. Se è in DPC, su ricetta rossa cartacea di un'altra regione non è dispensabile in DPC (Disciplinare DPC 2023, Delibera ALiSa 130/2023, punto E.11); altrimenti si eroga in convenzionata.` });
    return out;
  }
  if (f === 'sasn') {
    if (senzaSigla.length) out.push({ campo: 'DPC su ricetta SASN', stato: 'attenzione',
      note: `${senzaSigla.map(e => _nomeRiga(e.r)).join(', ')}: farmaco in DPC (${fonte}), ma sulle ricette SASN si eroga in regime convenzionato. Disciplinare DPC 2023, Delibera ALiSa 130/2023, punto E.11.` });
    return out;
  }

  // Erogazione in DPC (informazione, non abbassa il verdetto).
  const righeInfo = inDpc.map(({ r, dpc }) => {
    const nome = _nomeRiga(r);
    const diretta = dpc.voci.some(v => /distribuzione diretta/i.test(v.nota));
    if (dpc.esaurimento) {
      return `${nome}: in uscita dalla DPC (ad esaurimento scorte${diretta ? ', poi in esclusiva distribuzione diretta' : ''}): erogare in DPC se disponibile su GopenDPC`;
    }
    if (dpc.livello === 'aic' && !dpc.voci[0].esaurimento) return `${nome}: confezione in elenco, erogare in DPC per conto ASL${dpc.voci[0].uscita ? ` (${dpc.voci[0].nota})` : ''}`;
    const principio = dpc.principio.toLowerCase().replace(/\s+/g, ' ').trim();
    if (dpc.livello === 'aic') return `${nome}: questa confezione è ad esaurimento scorte; ${principio} resta in DPC con ${_esempi(dpc.inDistribuzione)}`;
    return `${nome}: ${principio} in elenco, verificare che la confezione prescritta sia tra quelle in DPC (${_esempi(dpc.inDistribuzione)}; anche altri marchi in lista di trasparenza)`;
  });
  out.push({ campo: 'Erogazione in DPC', stato: 'info', note: `${righeInfo.join('. ')}. Fonte: ${fonte}.` });

  // Contingentati: max 1 confezione per ricetta.
  if (daRighe) {
    const totali = new Map();
    for (const e of esami) {
      if (!e.cont || !e.dpc) continue; // non in Elenco A: va in convenzionata
      const k = e.cont.nome;
      const n = _confezioniDpc(e.r.confezioni);
      const prec = totali.get(k) || { nome: k, conf: 0, illeggibile: false };
      totali.set(k, { nome: k, conf: prec.conf + (n || 0), illeggibile: prec.illeggibile || n === null });
    }
    for (const t of totali.values()) {
      const fonteCont = el.contingentati.fonte;
      if (t.conf > 1) {
        out.push({ campo: 'DPC: farmaco contingentato', stato: 'attenzione',
          note: `${t.nome}: ${t.conf} confezioni prescritte, ma è contingentato a una confezione per ricetta in DPC. Erogare una confezione e invitare l'assistito a farsi fare dal medico ricette frazionate per le altre (${fonteCont}).` });
      } else {
        out.push({ campo: 'DPC: farmaco contingentato', stato: 'info',
          note: `${t.nome}: contingentato, massimo una confezione per ricetta in DPC${t.illeggibile ? ' (numero di confezioni non letto: verificare)' : ''} (${fonteCont}).` });
      }
    }
  }

  // Ricetta mista: righe in DPC e righe non in elenco (l'enoxaparina e' fuori da
  // esami: il suo canale lo decide canale-eparine.js).
  if (daRighe) {
    const nonDpc = esami.filter(e => !e.dpc && String(e.r.farmaco || '').trim());
    if (nonDpc.length) {
      const certa = inDpc.some(e => e.dpc.livello !== 'principio' && !e.dpc.esaurimento);
      out.push({ campo: 'Ricetta mista DPC + convenzionata', stato: 'attenzione',
        note: `${certa ? '' : 'Possibile '}ricetta mista: ${inDpc.map(e => _nomeRiga(e.r)).join(', ')} in DPC, ${nonDpc.map(e => _nomeRiga(e.r)).join(', ')} in convenzionata. Niente doppio canale: l'assistito sceglie il farmaco più urgente e si eroga solo quello (DGR Liguria 375/2024, circ. FF.Lig 0047/2024).` });
    }
  }
  return out;
}

// ── Lettura dell'Elenco A (tools/build-elenco-dpc.mjs) ───────────────────
// Stato di una riga dalla colonna "Fine distribuzione": 0 in distribuzione,
// 1 ad esaurimento scorte, null uscita dalla DPC (date passate, "esce",
// "cessata commercializzazione", "fascia C", "no dpc").
// riferimento (gg/mm/aaaa o Date, di solito la data di entrata in vigore
// dell'elenco; se manca oggi): una data di uscita successiva tiene la voce.
function _uscitaFutura(testo, riferimento) {
  const d = _dataDpc(testo);
  const rif = (riferimento && _dataDpc(riferimento)) || new Date();
  return !!d && d > rif;
}
function statoFineDistribuzione(testo, riferimento) {
  const t = String(testo == null ? '' : testo).toLowerCase().trim();
  if (!t) return 0;
  if (/esaurito/.test(t)) return null;
  const futura = _uscitaFutura(t, riferimento);
  if (/esce dalla dpc/.test(t)) return futura ? (/esaurim/.test(t) ? 1 : 0) : null;
  if (/esaurimento|esaurim/.test(t)) return 1;
  if (/subentro|contingentat|^nota alisa|^nota liguria/.test(t)) return 0;
  return futura ? 0 : null; // "ESCE", date passate, "cessata commercializzazione", "fascia C", "no dpc", "ex agg"
}

// CSV (separatore ; , o tab, virgolette doppie) -> righe di celle.
function csvRighe(testo) {
  const s = String(testo).replace(/^﻿/, '');
  const primaRiga = s.split(/\r?\n/).find(l => /AIC/i.test(l)) || s.split(/\r?\n/)[0];
  const sep = [';', '\t', ','].sort((a, b) => primaRiga.split(b).length - primaRiga.split(a).length)[0];
  const righe = [];
  let riga = [], cella = '', virg = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (virg) {
      if (c === '"' && s[i + 1] === '"') { cella += '"'; i++; }
      else if (c === '"') virg = false;
      else cella += c;
    } else if (c === '"') virg = true;
    else if (c === sep) { riga.push(cella); cella = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      riga.push(cella); righe.push(riga); riga = []; cella = '';
    } else cella += c;
  }
  if (cella || riga.length) { riga.push(cella); righe.push(riga); }
  return righe;
}

// Righe del foglio -> voci [aic, principio, specialita, stato, nota], una per AIC
// (se un AIC compare piu' volte vince lo stato migliore). Le colonne si trovano
// dall'intestazione ("AIC", "PRINCIPIO", "SPECIALITA", "Fine distribuzione").
function vociDaTabella(righe, riferimento) {
  const h = righe.findIndex(r => r.some(c => /^\s*AIC\s*$/i.test(c)) && r.some(c => /PRINCIPIO/i.test(c)));
  if (h < 0) throw new Error('intestazione con AIC e PRINCIPIO ATTIVO non trovata');
  const col = re => righe[h].findIndex(c => re.test(c));
  const cAic = col(/^\s*AIC\s*$/i), cPa = col(/PRINCIPIO/i), cSp = col(/SPECIALIT/i), cFine = col(/FINE/i);
  if ([cAic, cPa, cSp, cFine].some(i => i < 0)) throw new Error('colonne AIC/principio/specialità/fine distribuzione non trovate');
  const perAic = new Map();
  for (const r of righe.slice(h + 1)) {
    const aic = String(r[cAic] || '').replace(/\D/g, '');
    if (aic.length < 6) continue;
    const stato = statoFineDistribuzione(r[cFine], riferimento);
    if (stato === null) continue;
    const fine = String(r[cFine] || '').replace(/\s+/g, ' ').trim();
    const voce = [aic.padStart(9, '0'), String(r[cPa] || '').replace(/\s+/g, ' ').trim(),
      String(r[cSp] || '').replace(/\s+/g, ' ').trim(), stato];
    if (stato === 1 || (stato === 0 && _uscitaFutura(fine, riferimento) && !/^nota (alisa|liguria)/i.test(fine))) voce.push(fine.slice(0, 140));
    const prec = perAic.get(voce[0]);
    if (!prec || prec[3] > stato) perAic.set(voce[0], voce);
  }
  return [...perAic.values()].sort((a, b) => a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]));
}

// Sostituisce il valore di un campo di primo livello (aggiornato, vigore, fonte)
// in dpc-liguria.js: stringa tra apici con escape, quindi un apostrofo nel
// valore non rompe il file al giro successivo.
function impostaCampoElenco(src, campo, valore) {
  const re = new RegExp(`(\\n  ${campo}: )'(?:[^'\\\\\\n]|\\\\.)*'`);
  if (!re.test(src)) throw new Error(`campo ${campo} non trovato`);
  const q = "'" + String(valore).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  return src.replace(re, (_, inizio) => inizio + q);
}

// Byte del CSV -> testo: UTF-8, oppure Windows-1252 (il "CSV" di Excel in
// italiano) se in UTF-8 compaiono caratteri non validi.
function testoCsv(byte) {
  const utf8 = new TextDecoder('utf-8').decode(byte);
  return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(byte) : utf8;
}

// ── Export per browser + Node ────────────────────────────────────────────
const _exportsDpc = {
  registraElencoDpc, elencoDpc, cercaDpc, contingentato, controlliDpc, componenti,
  statoFineDistribuzione, csvRighe, vociDaTabella, impostaCampoElenco, testoCsv,
};
Object.assign(globalThis, _exportsDpc);
if (typeof module !== 'undefined' && module.exports) module.exports = _exportsDpc;
