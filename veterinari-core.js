// Ricette e medicinali veterinari (dal 02/01/2027): core puro, usato dalla
// verifica (index.html) e da "Prescrivibilita' farmaci" (farmaci.html).
//
// Fonti: D.Lgs. 218/2023 (artt. 25 e 28), Reg. UE 2019/6 (artt. 105-114),
// vademecum Federfarma "Farmaci veterinari" dic. 2025 (circ. 251/2025).
// I dati dei medicinali (veterinari-db.json) vengono dall'open data del
// Ministero: tools/build-veterinari-db.mjs. Test: tests/veterinari-*.test.js.
//
// La scadenza la calcola il codice, non Gemini: dipende dal tipo di farmaco
// (ATC veterinario) e dalla modalita' di prescrizione ufficiale.

const VET_FONTE = 'vademecum Federfarma dic. 2025';
const VET_DURATE = {
  '5g': { giorni: 5, testo: '5 giorni (antimicrobico)' },
  '30g': { giorni: 30, testo: '30 giorni' },
  '6m': { mesi: 6, testo: '6 mesi (ripetibile)' },
};

function _vetNorm(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

// Per la ricerca: "50mg" e "50 mg" sono la stessa cosa.
function _vetParole(s) {
  return _vetNorm(s).replace(/(\d)(MCG|MG|ML|KG|G|UI)\b/g, '$1 $2');
}
// Prima parola del nome; se e' di una o due lettere unisce le successive ("K-FLOX", "P.G. 600").
function _vetPrimo(s) {
  const w = _vetNorm(s).split(' ');
  let t = w.shift() || '';
  while (t.length < 3 && w.length) t += w.shift();
  return t;
}

// ── Dati ─────────────────────────────────────────────────────────────────

function vetProdotto(db, p) {
  return {
    nome: p[0], principi: db.principi[p[1]], atc: p[2], specie: db.specie[p[3]], ditta: db.ditte[p[4]],
    modalita: db.modalita[p[5]], info: db.info[p[6]],
    confezioni: p[7].map(c => ({ aic: c[0], descrizione: c[1], cessata: c[2] || '' })),
  };
}

// Ricerca per AIC (9 cifre) oppure per parole in nome, principio attivo e confezione.
function vetCerca(testo, db, max = 15) {
  if (!db) return { prodotti: [], totale: 0 };
  const aic = String(testo || '').match(/(?:^|\D)(\d{9})(?:\D|$)/);
  if (aic) {
    const p = db.prodotti.find(x => x[7].some(c => c[0] === aic[1]));
    if (!p) return { prodotti: [], totale: 0 };
    const v = vetProdotto(db, p);
    return { prodotti: [{ ...v, confezioni: v.confezioni.filter(c => c.aic === aic[1]) }], totale: 1 };
  }
  const parole = _vetParole(testo).split(' ').filter(Boolean);
  if (parole.join('').length < 3) return { prodotti: [], totale: 0 };
  const trovati = [];
  for (const p of db.prodotti) {
    const nome = _vetParole(p[0]), base = `${nome} ${_vetParole(db.principi[p[1]])}`;
    if (!base.includes(parole[0])) continue;
    const resto = parole.slice(1).filter(w => !base.includes(w));
    const conf = resto.length ? p[7].filter(c => { const d = ` ${_vetParole(c[1])} `; return resto.every(w => d.includes(/^\d+$/.test(w) ? ` ${w} ` : ` ${w}`)); }) : p[7];
    if (!conf.length) continue;
    const peso = nome.startsWith(parole[0]) ? 0 : nome.includes(parole[0]) ? 1 : 2;
    const v = vetProdotto(db, p);
    trovati.push({ peso, v: { ...v, confezioni: v.confezioni.filter(c => conf.some(x => x[0] === c.aic)) } });
  }
  trovati.sort((a, b) => a.peso - b.peso || a.v.nome.localeCompare(b.v.nome, 'it', { numeric: true }));
  return { prodotti: trovati.slice(0, max).map(x => x.v), totale: trovati.length };
}

// Prodotti che possono corrispondere a una riga della ricetta (null = nessuno).
// Con il solo nome possono restarne piu' d'uno: chi usa il risultato deve
// decidere solo se sono tutti d'accordo.
function vetTrovaRiga(riga, db) {
  if (!db || !riga) return null;
  const aic = String(riga.aic || '').replace(/\D/g, '');
  if (aic.length === 9) {
    const r = vetCerca(aic, db).prodotti;
    if (r.length) return r;
    // Gli AIC veterinari iniziano per 10: un altro AIC e' di un farmaco umano.
    if (!aic.startsWith('10')) return null;
  }
  const parole = _vetNorm(riga.farmaco).split(' ').filter(Boolean);
  const primo = _vetPrimo(riga.farmaco);
  if (primo.length < 3) return null;
  const candidati = db.prodotti.filter(p => _vetPrimo(p[0]) === primo);
  if (!candidati.length) return null;
  // Piu' parole del NOME in comune = prodotto piu' preciso ("Frontline Combo")
  const punti = candidati.map(p => {
    const nome = _vetNorm(p[0]).split(' ');
    return parole.filter(w => nome.includes(w)).length;
  });
  const top = Math.max(...punti);
  return candidati.filter((_, i) => punti[i] === top).map(p => vetProdotto(db, p));
}

// ── Classificazione ──────────────────────────────────────────────────────

// Dal codice ATC veterinario. 'si' = antibiotici, antimicotici e antivirali
// sistemici, intramammari, intestinali e intrauterini. 'verificare' = topici
// (pelle, occhi, orecchie) e antiprotozoari: la durata la conferma Vetinfo.
function vetAntimicrobico(atc) {
  const a = String(atc || '').toUpperCase();
  if (/^Q(J01|J02|J04|J05|J51|J54|A07A|G51A)/.test(a)) return 'si';
  if (/^Q(P51|D01|D06|D07C|D09|G01|G51|S01A|S01C|S02A|S02C|S03A|S03C)/.test(a)) return 'verificare';
  return 'no';
}

// Dal nome della sostanza: per i farmaci umani in deroga e per i veterinari
// senza codice ATC nei dati del Ministero (es. Stabox).
function vetSostanzaAntimicrobica(s) {
  const t = _vetNorm(s).replace(/\b(MITOMICIN|BLEOMICIN|DACTINOMICIN|PLICAMICIN)\w*|\bSULFASALAZ\w*/g, '');
  return /CILLIN|\bCEF|\bCEPH|PENEM|CICLIN|CYCLIN|MICIN|MYCIN|FLOXACIN|AMIKACIN|GENTAMIC|\bSULFA(?!T[EO])|TRIMETO?H?OPRIM|NIDAZOL|CONAZOL|TERBINAFIN|NISTATIN|ANFOTERICIN|COLISTIN|POLIMIXIN|BACITRACIN|RIFAXIMIN|RIFAMPICIN|CLAVULAN|LINEZOLID|NITROFURANTOIN|CLORAMFENICOL|FENICOLO|TIAMULIN|GRISEOFULVIN|CICLOVIR|OSELTAMIVIR|REMDESIVIR/.test(t);
}

// Antimicrobici riservati all'uomo (allegato Reg. UE 2022/1255): vietati per gli
// animali anche in deroga. Le cefalosporine contano solo se associate a un
// inibitore. Nomi commerciali: i piu' comuni, per quando manca il principio attivo.
function vetRiservatoUomo(s) {
  const t = _vetNorm(s);
  return /CARBENICILLIN|TICARCILLIN|TEMOCILLIN|PIPERACILLIN|AZLOCILLIN|MEZLOCILLIN|CEFTOBIPROL|CEFTAROLIN|CEFIDEROCOL|PENEM|AZTREONAM|FOSFOMICIN|FOSFOMYCIN|VANCOMICIN|VANCOMYCIN|VANCIN|TEICOPLANIN|DAPTOMICIN|DAPTOMYCIN|LINEZOLID|TEDIZOLID|FIDAXOMICIN|PLAZOMICIN|TIGECICLIN|TIGECYCLIN|ERAVACICLIN|OMADACICLIN/.test(t) ||
    /CEF.*(AVIBACTAM|TAZOBACTAM|SULBACTAM)|(AVIBACTAM|TAZOBACTAM|SULBACTAM).*CEF/.test(t) ||
    /MANTADIN|BALOXAVIR|CELGOSIVIR|FAVIPIRAVIR|GALIDESIVIR|LACTIMIDOM[IY]CIN|LANINAMIVIR|METISAZON|METHISAZON|MOLNUPIRAVIR|NITAZOXANID|TIZOXANID|OSELTAMIVIR|PERAMIVIR|RIBAVIRIN|TRIAZAVIRIN|UMIFENOVIR|ZANAMIVIR/.test(t) ||
    /\b(MONURIL|MERREM|INVANZ|TIENAM|TAZOCIN|ZYVOXID|TARGOSID|TYGACIL|DIFICLIR|TAMIFLU|RELENZA|MANTADAN|VANCOCINA|ZAVICEFTA|CUBICIN|ZERBAXA|FETCROJA|XYDALBA|TENKASI|XOFLUZA|LAGEVRIO|ZINFORO|MABELIO|VABOREM|RECARBRIO|SIVEXTRO|XERAVA|AZACTAM|CAYSTON|EXBLIFEP|EMBLAVEO|REBETOL|COPEGUS)\b/.test(t);
}

function _vetAnti(p) {
  if (p.atc) return vetAntimicrobico(p.atc);
  return vetSostanzaAntimicrobica(`${p.nome} ${p.principi}`) ? 'si' : 'no';
}

// Sostanza della Tabella dei medicinali (DPR 309/90): alcuni veterinari non
// riportano la sezione nei dati del Ministero (Phenocoat, Butorvet, Tramcoat).
function vetSostanzaStupefacente(s) {
  return /FENOBARB|BARBITAL|BUTORFANOL|TRAMADOL|TAPENTADOL|KETAMIN|TILETAMIN|METADON|(?<!APO)MORFIN|MORFON|FENTAN[IY]L|BUPRENORF|BUPRENORPH|OSSICODON|CODEIN|NANDROLON|AZEPAM|AZOLAM/.test(_vetNorm(s));
}
function vetSezioneDubbia(p) {
  return !vetSezione(p) && vetRegime(p) !== 'libero' && vetSostanzaStupefacente(p.principi);
}

function vetSezione(p) {
  const m = String(p.info || '').match(/309\/90[^]*?sezione\s+([A-E])\b|sezione\s+([A-E])\b[^]*?309\/90/i);
  if (m) return (m[1] || m[2]).toUpperCase();
  if (/speciale stupefacente/i.test(p.modalita)) return 'A';
  return '';
}

function vetRegime(p) {
  const m = String(p.modalita || '').toLowerCase();
  if (/senza obbligo/.test(m)) return 'libero';
  if (/non vendibile/.test(m)) return 'non-vendibile';
  if (/speciale stupefacente/.test(m)) return 'speciale';
  if (/non ripetibile/.test(m)) return 'non-ripetibile';
  if (/ripetibile/.test(m)) return 'ripetibile';
  return 'ignoto';
}

function vetRiservato(p) {
  return vetRegime(p) === 'non-vendibile' ||
    /detenzion[^.]*esclusiv|uso esclusivo del medico veterinario|non per la vendita al pubblico/i.test(p.info || '');
}
// Limiti parziali (solo la somministrazione, solo alcuni usi): il testo ufficiale.
function vetLimiti(p) {
  if (vetRiservato(p)) return '';
  const frase = String(p.info || '').replace(/\bn\. /g, 'n.').split(/\.(?:\s+|(?=[A-Z]))/).find(x => /medico veterinario/i.test(x));
  if (!frase) return '';
  const t = frase.trim().replace(/\.+$/, '');
  return t.charAt(0).toUpperCase() + t.slice(1) + '.';
}

// Durata della ricetta: '' se non serve o non e' nota.
function vetDurata(p) {
  const r = vetRegime(p);
  if (r === 'libero' || r === 'non-vendibile' || r === 'ignoto') return '';
  if (_vetAnti(p) === 'si') return '5g';
  return r === 'ripetibile' ? '6m' : '30g';
}

// ── Validita' ────────────────────────────────────────────────────────────

function _vetData(s) {
  if (s instanceof Date) return new Date(s.getFullYear(), s.getMonth(), s.getDate());
  const t = String(s || '').trim();
  let g, m, a, x;
  if ((x = t.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [, a, m, g] = x;
  else if ((x = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) [, g, m, a] = x;
  else return null;
  const d = new Date(+a, +m - 1, +g);
  return d.getMonth() === +m - 1 && d.getDate() === +g ? d : null;
}
function _vetDMY(d) {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

// ultimo = ultimo giorno utile contando il giorno di emissione (indicazione del
// Ministero); confine = giorno dopo, che qualcuno considera ancora valido.
function vetScadenza(data, durata) {
  const d = _vetData(data), v = VET_DURATE[durata];
  if (!d || !v) return null;
  let confine;
  if (v.giorni) confine = new Date(d.getFullYear(), d.getMonth(), d.getDate() + v.giorni);
  else {
    const fineMese = new Date(d.getFullYear(), d.getMonth() + v.mesi + 1, 0).getDate();
    confine = new Date(d.getFullYear(), d.getMonth() + v.mesi, Math.min(d.getDate(), fineMese));
  }
  return { ultimo: new Date(confine.getFullYear(), confine.getMonth(), confine.getDate() - 1), confine };
}

// Scadenza da proporre nel modulo (yyyy-mm-dd), '' se il farmaco non e' riconosciuto.
function vetScadenzaFarmaco(data, farmaco, db) {
  const pp = vetTrovaRiga({ farmaco }, db);
  const durate = pp ? [...new Set(pp.map(vetDurata))] : [];
  const s = durate.length === 1 ? vetScadenza(data, durate[0]) : null;
  if (!s) return '';
  const [g, m, a] = _vetDMY(s.ultimo).split('/');
  return `${a}-${m}-${g}`;
}

function _vetControlloValidita(nome, durata, { data, stato, oggi, certo }) {
  const campo = `Validità — ${nome}`, testo = VET_DURATE[durata].testo;
  const s = vetScadenza(data, durata);
  if (!s) return { campo, stato: 'attenzione', note: `Data di emissione non letta: la ricetta vale ${testo}. Verifica la data.` };
  const fine = _vetDMY(s.ultimo);
  if (stato === 'gia-spedita') return { campo, stato: 'info', note: `Andava spedita entro il ${fine}: ${testo} dall'emissione. Verifica la data di spedizione su Vetinfo.` };
  const g = _vetData(oggi || new Date());
  if (_vetData(data) > g) return { campo, stato: 'attenzione', note: 'La data di emissione è nel futuro: verifica che sia letta bene.' };
  if (g > s.confine) {
    return certo
      ? { campo, stato: 'errore', bloccante: true, note: `Scaduta il ${fine}: vale ${testo}, giorno di emissione compreso.` }
      : { campo, stato: 'attenzione', note: `Probabilmente scaduta il ${fine} (${testo}): verifica su Vetinfo.` };
  }
  if (g > s.ultimo) return { campo, stato: 'attenzione', note: `Ultimo giorno utile ${fine} (${testo}): verifica su Vetinfo se è ancora spedibile.` };
  return { campo, stato: 'info', note: `Spedibile fino al ${fine}: ${testo}, giorno di emissione compreso.` };
}

// La ricetta per scorta del veterinario vale 30 giorni, anche se ripetibile.
function _vetDurataScopo(durata, scopo) {
  return scopo === 'scorta' && durata === '6m' ? '30g' : durata;
}

// Scadenza secondo lo scopo della ricetta. Antimicrobici per scorta: le fonti non
// chiariscono se valgano 5 o 30 giorni, quindi nel mezzo decide Vetinfo.
function _vetValidita(nome, durata, scopo, opz) {
  const c = _vetControlloValidita(nome, _vetDurataScopo(durata, scopo), opz);
  const scorta = scopo === 'scorta', incerto = scopo === 'non_leggibile';
  const s30 = vetScadenza(opz.data, '30g');
  if (!s30 || !(scorta || incerto)) return c;
  const g = _vetData(opz.oggi || new Date());
  if (durata === '6m' && incerto && c.stato === 'info' && g > s30.ultimo) c.note += ' Se è per scorta vale 30 giorni.';
  if (durata !== '5g') return c;
  const fine5 = _vetDMY(vetScadenza(opz.data, '5g').ultimo), fine30 = _vetDMY(s30.ultimo);
  if (opz.stato === 'gia-spedita') return { ...c, note: `Antimicrobico: andava spedita entro il ${fine5} (5 giorni); se per scorta il termine può essere il ${fine30} (30 giorni). Verifica su Vetinfo.` };
  if (g <= vetScadenza(opz.data, '5g').confine) return c; // nei termini, confine o data futura
  if (g > s30.confine) return _vetControlloValidita(nome, '30g', opz);
  return { campo: c.campo, stato: 'attenzione', note: scorta
    ? `Antimicrobico per scorta: passati i 5 giorni, può valere fino al ${fine30} (30 giorni). Verifica su Vetinfo.`
    : `Scaduta il ${fine5} se è per il proprietario (5 giorni, antimicrobico); se è per scorta può valere fino al ${fine30}. Verifica su Vetinfo.` };
}

// ── Controlli del sistema sulla ricetta ──────────────────────────────────

const _VET_SPECIE = [[/\b(CAN[EI]|CAGN\w*)\b/, 'CANI'], [/\bGATT\w*\b/, 'GATTI'], [/\bCONIGLI\w*\b/, 'CONIGLI'], [/\bFURETT\w*\b/, 'FURETTI'],
  [/\b(CAVALL\w*|EQUIN\w*|EQUID\w*|ASIN\w*|PONY)\b/, 'EQUIDI'], [/\b(BOVIN\w*|VACC\w*|VITELL\w*)\b/, 'BOVINI'], [/\b(SUIN\w*|MAIAL\w*)\b/, 'SUINO'],
  [/\b(OVIN\w*|PECOR\w*)\b/, 'OVINI'], [/\b(CAPRIN\w*|CAPR[AE])\b/, 'CAPRINI'], [/\b(POLL[OI]|GALLIN\w*)\b/, 'POLLO']];

// Confezioni con durate diverse e nome senza AIC: si decide solo dove sono d'accordo.
function _vetValiditaVariabile(nome, durate, dubbio, { data, stato, oggi }) {
  const campo = `Validità — ${nome}`;
  const ordine = ['5g', '30g', '6m'].filter(d => durate.includes(d));
  const varia = { campo, stato: 'attenzione', note: 'La durata cambia secondo la confezione (5 giorni, 30 giorni o 6 mesi): verifica su Vetinfo.' };
  if (!ordine.length) return { ...varia, note: 'Regime non indicato dal Ministero: verifica su Vetinfo.' };
  if (stato === 'gia-spedita') return vetScadenza(data, ordine[0]) ? { ...varia, stato: 'info' } : _vetControlloValidita(nome, ordine[0], { data, stato, oggi });
  const opz = { data, stato, oggi, certo: !durate.includes('') };
  const lunga = _vetControlloValidita(nome, ordine[ordine.length - 1], opz);
  if (lunga.stato !== 'info') return lunga; // scaduta comunque, data futura o non letta
  const breve = _vetControlloValidita(nome, ordine[0], opz);
  return breve.stato === 'info' ? { campo, stato: 'info', note: `Nei termini per tutte le confezioni con questo nome.${dubbio ? ' Se Vetinfo lo tratta come antimicrobico vale 5 giorni.' : ''}` } : varia;
}

function _vetVietato(nome) {
  return { campo: `Riservato all'uomo — ${nome}`, stato: 'errore', bloccante: true, note: 'Antimicrobico riservato all\'uomo: non prescrivibile né dispensabile per animali, nemmeno in deroga o per scorta (Reg. UE 2022/1255).' };
}

// r = risposta di Gemini (righe, ricetta). Le voci 'info' non cambiano l'esito.
function controlliVeterinari(r, { db, stato, data, oggi, farmaciModulo, farmacoScritto } = {}) {
  const ric = r && r.ricetta && typeof r.ricetta === 'object' ? r.ricetta : {};
  let righe = (r && Array.isArray(r.righe) ? r.righe : []).filter(x => x && (x.farmaco || x.aic));
  if (!righe.length) righe = [...new Set((farmaciModulo || []).map(n => String(n || '').trim()).filter(Boolean))].map(farmaco => ({ farmaco }));

  // Nome scritto dal farmacista: prevale su quello letto male, se e' un veterinario
  // o un antimicrobico riservato all'uomo.
  const scritto = _vetNorm(farmacoScritto);
  if (scritto && !righe.some(x => _vetPrimo(x.farmaco) === _vetPrimo(farmacoScritto)) && (vetRiservatoUomo(farmacoScritto) || vetTrovaRiga({ farmaco: farmacoScritto }, db))) {
    righe = righe.length <= 1 ? [{ farmaco: farmacoScritto }] : [...righe, { farmaco: farmacoScritto }];
  }

  if (!db) {
    // Il divieto non dipende dal prontuario: si controlla anche senza dati.
    const vietati = righe.filter(x => vetRiservatoUomo(`${x.farmaco || ''} ${x.principio_attivo || ''}`)).map(x => _vetVietato(String(x.farmaco || x.aic).trim()));
    return [...vietati, { campo: 'Prontuario veterinario', stato: 'attenzione', note: 'Dati non caricati: verifica a mano scadenza (5 giorni antimicrobici, 30 giorni, 6 mesi se ripetibile) e regime.' }];
  }

  const out = [];
  let soloSezA = righe.length > 0, soloLiberi = righe.length > 0, serve = false;
  const dubbia = nome => out.push({ campo: `Stupefacente — ${nome}`, stato: 'attenzione', note: 'Contiene una sostanza stupefacente: verifica la sezione prima di spedire (registro per le sez. A, B e C).' });
  for (const riga of righe) {
    const nome = String(riga.farmaco || riga.aic).trim();
    const pp = vetTrovaRiga(riga, db);
    // "Prednisolone", "Meloxicam": senza AIC puo' essere anche il farmaco umano.
    const perAic = pp && pp.some(p => p.confezioni.some(x => x.aic === String(riga.aic || '').replace(/\D/g, '')));
    const generico = pp && !perAic && pp.some(p => _vetNorm(p.principi).split(' ').includes(_vetPrimo(nome)));
    if (!pp || generico) {
      soloSezA = soloLiberi = false;
      const sostanza = `${nome} ${riga.principio_attivo || ''}`, uomo = vetRiservatoUomo(sostanza);
      out.push(generico
        ? { campo: `Nome generico — ${nome}`, stato: 'info', note: 'Esiste sia veterinario sia umano: controlla l\'AIC. Il farmaco umano è uso in deroga.' }
        : { campo: `Farmaco non veterinario — ${nome}`, stato: 'info', note: 'Non trovato nel prontuario veterinario: se è un farmaco umano è uso in deroga (di norma indicato nelle note della REV).' + (uomo || String(riga.principio_attivo || '').trim() ? '' : ' Se è un antimicrobico, controlla che non sia riservato all\'uomo (vietato per animali).') });
      if (uomo) out.push(_vetVietato(nome));
      const opz = { data, stato, oggi, certo: false };
      const v = uomo ? _vetControlloValidita(nome, '5g', opz)
        : _vetValidita(nome, vetSostanzaAntimicrobica(sostanza) ? '5g' : '30g', ric.scopo, opz);
      if (v.stato === 'info' && !vetSostanzaAntimicrobica(sostanza)) {
        v.note += ' Se è un antimicrobico vale 5 giorni.';
        if (!generico && !String(riga.principio_attivo || '').trim() && _vetControlloValidita(nome, '5g', opz).stato !== 'info') v.stato = 'attenzione';
      }
      if (!uomo || v.stato !== 'info') out.push(v); // niente "spedibile" se e' vietato
      if (vetSostanzaStupefacente(sostanza)) dubbia(nome);
      continue;
    }
    const unici = f => [...new Set(pp.map(f))];
    const regimi = unici(vetRegime), durate = unici(vetDurata), sezioni = unici(vetSezione);
    const sez = sezioni.length === 1 ? sezioni[0] : '';
    if (sez !== 'A') soloSezA = false;
    if (!(regimi.length === 1 && regimi[0] === 'libero')) soloLiberi = false;
    if (!regimi.includes('libero')) serve = true;

    if (regimi.length === 1 && regimi[0] === 'libero') {
      out.push({ campo: `Regime — ${nome}`, stato: 'info', note: 'Non richiede ricetta veterinaria.' });
    } else if (durate.length === 1 && durate[0]) {
      const c = _vetValidita(nome, durate[0], ric.scopo, { data, stato, oggi, certo: true });
      if (durate[0] !== '5g' && pp.some(p => _vetAnti(p) === 'verificare') && c.stato === 'info') {
        c.note += ' Se Vetinfo lo tratta come antimicrobico vale 5 giorni.';
      }
      out.push(c);
    } else {
      const c = _vetValiditaVariabile(nome, [...new Set(durate.map(d => _vetDurataScopo(d, ric.scopo)))], pp.some(p => _vetAnti(p) === 'verificare'), { data, stato, oggi });
      const s30 = vetScadenza(data, '30g');
      if (ric.scopo === 'non_leggibile' && c.stato === 'info' && stato !== 'gia-spedita' && s30 && _vetData(oggi || new Date()) > s30.ultimo) c.note += ' Se è per scorta vale 30 giorni.';
      out.push(c);
    }

    if (sezioni.length > 1 && sezioni.some(Boolean)) {
      out.push({ campo: `Stupefacente — ${nome}`, stato: 'attenzione', note: 'La sezione della Tabella dei medicinali cambia secondo la confezione: verificala prima di spedire.' });
    } else if (!sez && pp.some(vetSezioneDubbia)) {
      dubbia(nome);
    } else if (sez === 'A') {
      const scorta = ric.scopo === 'scorta';
      out.push(ric.formato === 'rev' && !scorta
        ? { campo: `Stupefacente Sez. A — ${nome}`, stato: 'attenzione', note: 'Al proprietario serve la ricetta cartacea ministeriale: la REV vale solo per l\'approvvigionamento del veterinario (art. 42 DPR 309/90).' }
        : { campo: `Stupefacente Sez. A — ${nome}`, stato: 'info', note: 'Registro di carico e scarico.' });
    } else if (sez === 'B' || sez === 'C') {
      out.push({ campo: `Stupefacente Sez. ${sez} — ${nome}`, stato: 'info', note: 'Annotare numero e data della REV nel registro di carico e scarico. Non serve stampare la REV.' });
    } else if (sez) {
      out.push({ campo: `Stupefacente Sez. ${sez} — ${nome}`, stato: 'info', note: 'Con REV. Nessuna annotazione sul registro.' });
    }

    if (pp.every(vetRiservato) && ric.scopo !== 'scorta') {
      out.push({ campo: `Riservato al veterinario — ${nome}`, stato: 'attenzione', note: 'Uso e detenzione riservati al medico veterinario: non consegnare al proprietario.' });
    }
    const limiti = unici(vetLimiti);
    if (limiti.length === 1 && limiti[0]) out.push({ campo: `Uso — ${nome}`, stato: 'info', note: limiti[0] });

    const sp = _VET_SPECIE.find(([re]) => re.test(_vetNorm(ric.specie)));
    if (sp && pp.every(p => p.specie && !p.specie.includes(sp[1]) && !p.specie.includes('TUTTE LE SPECIE'))) {
      out.push({ campo: `Specie — ${nome}`, stato: 'info', note: `Autorizzato per ${unici(p => p.specie).join(' / ').toLowerCase()}: per questa specie è uso in deroga, la ricetta resta valida.` });
    }
  }
  if (r && r.verdetto === 'NON_NECESSARIA' && serve) {
    out.push({ campo: 'Ricetta necessaria', stato: 'attenzione', note: 'Secondo il prontuario del Ministero almeno un medicinale richiede la ricetta veterinaria.' });
  }
  if (['cartacea', 'ricalco'].includes(ric.formato) && !soloSezA && !soloLiberi) {
    out.push({ campo: 'Formato della ricetta', stato: 'attenzione', note: 'La REV è obbligatoria: carta solo per la Sez. A, il blocco nazionale di Vetinfo o una ricetta UE.' });
  }
  return out;
}

// ── Adempimenti per "Prescrivibilita' farmaci" (farmaci.html) ────────────

const VET_TITOLI = {
  libero: ['no', 'Senza obbligo di ricetta'], ripetibile: ['si', 'Ricetta elettronica veterinaria ripetibile'],
  'non-ripetibile': ['si', 'Ricetta elettronica veterinaria non ripetibile'], speciale: ['ricalco', 'Ricetta cartacea ministeriale (stupefacente)'],
  'non-vendibile': ['non-vendibile', 'Non vendibile al pubblico'], ignoto: ['ignoto', 'Regime non indicato dal Ministero'],
};
function vetTitolo(p) {
  const [livello, titolo] = VET_TITOLI[vetRegime(p)];
  return { livello, titolo };
}

function vetAdempimenti(p) {
  const r = vetRegime(p), sez = vetSezione(p), durata = vetDurata(p);
  const fonte = x => `${x ? x + ' — ' : ''}${VET_FONTE}`;
  if (r === 'libero') return [{ tipo: 'nota', testo: 'Nessuna ricetta e nessuna registrazione su Vetinfo.', fonte: fonte('') }];
  if (r === 'non-vendibile') return [{ tipo: 'nota', testo: 'Solo per il medico veterinario: non consegnare al proprietario.', fonte: 'Prontuario del Ministero della Salute' }];
  const aa = [];
  if (vetLimiti(p)) aa.push({ tipo: 'nota', testo: vetLimiti(p), fonte: 'Prontuario del Ministero della Salute' });
  if (vetSezioneDubbia(p)) aa.push({ tipo: 'obbligo', testo: 'Contiene una sostanza stupefacente ma il Ministero non indica la sezione: verificarla prima di spedire. Sez. A, B e C: registro di carico e scarico.', fonte: fonte('DPR 309/90') });
  if (vetRiservato(p)) aa.push({ tipo: 'obbligo', testo: 'Uso e detenzione riservati al medico veterinario: non consegnare al proprietario.', fonte: 'Prontuario del Ministero della Salute' });
  if (sez === 'A') {
    aa.push({ tipo: 'obbligo', testo: 'Al proprietario: ricetta cartacea ministeriale (DM 10/3/2006), 30 giorni. Con REV solo l\'approvvigionamento del veterinario.', fonte: fonte('artt. 42-43 DPR 309/90') });
    aa.push({ tipo: 'obbligo', testo: 'Conservare la ricetta cartacea: 2 anni per gli animali da compagnia, 5 anni (prudenziale) per quelli da produzione di alimenti.', fonte: fonte('') });
  } else {
    aa.push({ tipo: 'obbligo', testo: 'Ricetta elettronica (REV): servono numero e PIN. Carta solo in caso di blocco nazionale di Vetinfo o per una ricetta UE.', fonte: fonte('art. 28 D.Lgs. 218/2023') });
    if (durata) {
      aa.push({ tipo: 'obbligo', testo: `Controllare la data: la ricetta vale ${VET_DURATE[durata].testo}, giorno di emissione compreso.`, fonte: fonte(durata === '5g' ? 'art. 105 Reg. UE 2019/6' : 'art. 28 D.Lgs. 218/2023') });
    }
    if (durata) {
      aa.push({ tipo: 'nota', testo: durata === '5g'
        ? 'I 5 giorni valgono per la ricetta del proprietario. Se è per scorta del veterinario può valere 30 giorni: verificare su Vetinfo.'
        : `Se la ricetta è per scorta del veterinario vale 30 giorni${durata === '6m' ? ', anche se il medicinale è ripetibile' : ''}.`, fonte: fonte('') });
    }
    if (durata !== '5g' && _vetAnti(p) === 'verificare') aa.push({ tipo: 'nota', testo: 'Può essere trattato come antimicrobico: in quel caso vale 5 giorni. Verificare su Vetinfo.', fonte: fonte('') });
    if (r === 'ripetibile') aa.push({ tipo: 'nota', testo: 'Numero di confezioni ancora vendibili: fa fede quello indicato da Vetinfo.', fonte: fonte('') });
    aa.push({ tipo: 'obbligo', testo: 'Registrare la dispensazione su Vetinfo. La REV non va stampata né conservata.', fonte: fonte('') });
  }
  if (sez === 'A' || sez === 'B' || sez === 'C') aa.push({ tipo: 'obbligo', testo: `Stupefacente sez. ${sez}: annotare l'uscita nel registro di carico e scarico, con numero e data della ricetta.`, fonte: fonte('DPR 309/90') });
  aa.push({ tipo: 'nota', testo: 'Sostituzione solo con un equivalente, più conveniente o se il prescritto manca, informando il cliente. Il Ministero rimanda al suo elenco degli equivalenti; per Federfarma va bene anche un farmaco identico fuori elenco. Non serve l\'assenso del veterinario. Mai con un farmaco "analogo".', fonte: fonte('art. 25 D.Lgs. 218/2023') });
  return aa;
}

// Voce 3: unisce i dosaggi dello stesso medicinale che hanno le stesse regole.
function vetRaggruppa(prodotti) {
  const gruppi = new Map();
  for (const p of prodotti) {
    const sostanze = [...new Set(String(p.principi || '').split('|').map(x => x.split(' - ')[0].trim().toLowerCase()).filter(Boolean))].join(', ');
    const chiave = JSON.stringify([p.nome, sostanze, p.specie, vetRegime(p), vetAdempimenti(p)]);
    if (!gruppi.has(chiave)) gruppi.set(chiave, { ...p, sostanze, confezioni: [] });
    gruppi.get(chiave).confezioni.push(...p.confezioni);
  }
  return [...gruppi.values()];
}

// ── Istruzioni a Gemini ──────────────────────────────────────────────────

// Parte fissa del prompt per la ricetta veterinaria: separata da quella dei
// farmaci umani, le cui regole (timbro, prezzo, NRE, note AIFA) non valgono.
function promptVeterinario({ isPre, requisiti }) {
  return `Sei un farmacista italiano esperto di medicinali veterinari. Verifica la RICETTA VETERINARIA descritta in fondo, dopo queste istruzioni (immagini allegate e dati inseriti dal farmacista).

NORMATIVA:
${requisiti}

PRIORITA' DEI DATI: i campi compilati dal farmacista sono AUTORITARI rispetto alla tua lettura dell'immagine. Le conferme visive valgono cosi': PRESENTE = "ok", ASSENTE = "errore", ILLEGGIBILE = "attenzione". Un campo del modulo vuoto NON e' un errore: leggi il dato dall'immagine.

FORMATO:
- REV (ricetta elettronica veterinaria): promemoria stampato o schermata con numero di ricetta e PIN. NON segnalare come mancanti firma autografa, timbro, codice fiscale del veterinario o prezzo: il veterinario e' identificato dal sistema. Il PIN che leggi NON va riportato nella risposta.
- CARTACEA: ammessa solo per gli stupefacenti della sezione A (ricettario ministeriale DM 10/3/2006), in caso di blocco nazionale di Vetinfo (firmata, timbrata e con recapito telefonico) e per le ricette di altri Paesi UE. Qui firma del veterinario e data sono necessarie.
- RICETTA DI UN ALTRO PAESE UE: valida se contiene tutti gli elementi obbligatori (Reg. UE 2019/6 art. 105 par. 5); non si registra su Vetinfo; conservarne l'originale o una copia. Per un farmaco umano in deroga la validita' e' incerta: "attenzione".

REGOLE:
- La validita' (5 giorni, 30 giorni, 6 mesi) la calcola il SISTEMA dopo la tua analisi: NON aggiungere controlli sulla scadenza. Lo stesso per sezione degli stupefacenti, registro, specie autorizzate e antimicrobici riservati all'uomo.
- "scopo" della ricetta: "scorta" solo se e' scritto che e' per scorta (propria, di struttura o di impianto) o approvvigionamento del veterinario; "proprietario" se sono indicati l'animale o il suo proprietario; altrimenti "non_leggibile".
- Un elemento obbligatorio che non vedi su una REV: "attenzione" con nota "verificare su Vetinfo", NON "errore". Il sistema non consente di emettere REV irregolari e la legge non prevede l'invalidita' per un elemento mancante.
- USO IN DEROGA (farmaco umano, di un'altra specie o indicazione, galenico): se non e' dichiarato nelle note usa "info", la ricetta resta valida.
- SOSTITUZIONE (art. 25 D.Lgs. 218/2023): il farmacista puo' sostituire con un equivalente (stessi principi attivi, dose, forma, specie e indicazione) senza assenso del veterinario, informando il cliente. MAI con un farmaco "analogo" (principio attivo o forma diversi). Per un farmaco umano in deroga valgono le regole dei generici umani.
- ANIMALI DA PRODUZIONE DI ALIMENTI (bovini, suini, ovini, caprini, pollame, conigli, equidi non esclusi): deve esserci il tempo di attesa, anche se pari a zero. Per cani e gatti NON segnalarlo.
- ANTIMICROBICI per profilassi o metafilassi: serve una dichiarazione del veterinario.
- NON applicare le regole dei farmaci umani (SSN, ticket, esenzioni, piani terapeutici, documento del ritirante).
- Se l'immagine NON e' una ricetta veterinaria (nessun animale ne' veterinario): controllo "Discordanza tipo ricetta" stato "attenzione".
- Il confronto con la banca dati FOFI lo esegue il sistema dopo la tua analisi, salvo segnalazioni gia' riportate in fondo.

${isPre ? `MODALITA': PRE-DISPENSAZIONE (ricetta non ancora spedita). In "azioni_richieste" metti le cose da fare prima di consegnare, solo se pertinenti:
  * REV: "Richiamare la ricetta su Vetinfo con numero e PIN e registrare la dispensazione".
  * Se esiste un equivalente piu' conveniente: "Informare il cliente".
  * Ricetta UE: "Conservare la ricetta o una copia".
- "VALIDA": elementi presenti. "ATTENZIONE": qualcosa da verificare. "NON_VALIDA": solo per cartacea senza firma o data, oppure non e' una prescrizione.`
    : `MODALITA': POST-DISPENSAZIONE (ricetta gia' spedita). Linguaggio diagnostico, mai prescrittivo. L'immagine di una REV non dimostra la registrazione: controllo "Registrazione su Vetinfo" stato "info" con nota "verificare sul portale". Timbro di spedizione e prezzo NON sono richiesti su una REV.
- "VALIDA": nessuna irregolarita' visibile. "ATTENZIONE": qualcosa da verificare. "NON_VALIDA": solo per cartacea senza firma o data.`}
- "SOSPETTA_FALSA": corrispondenze FOFI o dati alterati. "NON_NECESSARIA": nessun prodotto della ricetta richiede prescrizione.

Rispondi SOLO con JSON valido, senza testo prima o dopo:

{
  "verdetto": "VALIDA" | "NON_VALIDA" | "ATTENZIONE" | "SOSPETTA_FALSA" | "NON_NECESSARIA",
  "sommario": "max 25 parole",
  "punteggio": 0-100,
  "controlli": [ { "campo": "nome requisito", "stato": "ok"|"errore"|"attenzione"|"info", "note": "max 20 parole" } ],
  "azioni_richieste": ["azione"],
  "azioni_urgenti": [],
  "medico_prescrittore": "nome e cognome del veterinario, senza titoli; stringa vuota se non leggibile",
  "farmaci": ["nome di ogni medicinale prescritto, senza dosaggio"],
  "data_prescrizione": "data di emissione gg/mm/aaaa; stringa vuota se non leggibile",
  "righe": [ { "farmaco": "nome completo come scritto sulla riga", "aic": "codice AIC di 9 cifre se stampato, altrimenti stringa vuota", "principio_attivo": "principio attivo, stringa vuota se non lo sai", "confezioni": numero oppure null } ],
  "ricetta": { "formato": "rev" | "cartacea" | "ricalco" | "estera" | "non_leggibile", "scopo": "proprietario" | "scorta" | "non_leggibile", "specie": "specie dell'animale, stringa vuota se non leggibile", "righe_complete": true | false }
}

"righe": una voce per ogni medicinale VISTO NELLA FOTO; senza foto lascia []. Includi 6-10 controlli specifici.`;
}

// ── Caricamento dei dati nel browser (una volta sola) ────────────────────

let _vetCaricamento = null;
function caricaVeterinari() {
  if (!_vetCaricamento) {
    _vetCaricamento = fetch('veterinari-db.json')
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(db => { globalThis.VET_DB = db; return db; })
      .catch(e => { console.warn('[Verifica] prontuario veterinario non caricato:', e); _vetCaricamento = null; return null; });
  }
  return _vetCaricamento;
}

// ── Export per browser + Node ────────────────────────────────────────────

const _vetExports = { vetSezioneDubbia, vetCerca, vetRaggruppa, vetTrovaRiga, vetAntimicrobico, vetSezione, vetRegime, vetRiservato, vetRiservatoUomo, vetDurata, vetScadenza, vetScadenzaFarmaco, vetTitolo, vetAdempimenti, controlliVeterinari, promptVeterinario, caricaVeterinari };
Object.assign(globalThis, _vetExports);
if (typeof module !== 'undefined' && module.exports) module.exports = _vetExports;
