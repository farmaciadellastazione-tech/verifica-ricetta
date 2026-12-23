// farmaci-core.js — "Che ricetta serve?": dal nome (o AIC) di un farmaco al
// regime di dispensazione, alla classe SSN, alla sezione stupefacenti e alla
// DPC regionale. Usato da farmaci.html.
//
// Fonte dei dati del medicinale: Banca Dati Farmaci AIFA, interrogata online
// (la stessa che alimenta medicinali.aifa.gov.it; CORS aperto, nessuna chiave).
// Non e' un'API documentata: se AIFA ne cambia il formato, prodottiDaRispostaAifa
// lo segnala con un errore chiaro invece di mostrare dati sbagliati.
//
// Cosa NON dice l'AIFA e viene aggiunto qui:
//   • la sezione della Tabella dei medicinali (DPR 309/90), dedotta dal regime
//     AIFA + principio attivo con le stesse regole del prompt di index.html
//     (blocchi "VALIDITA' RICETTA BIANCA" e "REGOLA PRIORITARIA SUL DOCUMENTO");
//   • la DPC, che e' regionale: cercaDpc/contingentato di dpc-core.js sull'elenco
//     della regione della farmacia (dpc-liguria.js).
//
// Logica pura come dpc-core.js: farmaci.html via <script src>, vitest via import.
// I nomi delle funzioni hanno il prefisso "farmaci"/"_far" per non scontrarsi
// con gli altri script classici (spazio globale condiviso).

const AIFA_API_RICERCA = 'https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/formadosaggio/ricerca';
const AIFA_SITO = 'https://medicinali.aifa.gov.it';

// ── Testo da cercare ─────────────────────────────────────────────────────
// Un AIC (9 cifre, anche "A012745143" o "AIC n. 012745143") vince sul nome.
function farmaciTestoRicerca(input) {
  const t = String(input == null ? '' : input).replace(/\s+/g, ' ').trim();
  const aic = t.match(/(?:^|\D)(\d{9})(?:\D|$)/);
  if (aic) return aic[1];
  return t;
}

function farmaciUrlRicerca(testo, pagina = 0) {
  return `${AIFA_API_RICERCA}?query=${encodeURIComponent(testo)}&spellingCorrection=true&page=${pagina}`;
}

// ── Regimi di fornitura (classificazione ai fini della fornitura) ────────
// Testi allineati al prompt di index.html; articoli del D.Lgs. 219/2006 citati
// solo dove gia' verificati (88 RR, 89 RNR, 92 OSP).
const REGIMI_FORNITURA = {
  OTC: { nome: 'Senza ricetta — da banco (OTC)', ricetta: false,
    spiegazione: 'Medicinale da banco: si vende senza ricetta.' },
  SOP: { nome: 'Senza ricetta (SOP)', ricetta: false,
    spiegazione: 'Senza obbligo di prescrizione, non da banco: si vende senza ricetta, consigliato dal farmacista.' },
  RR: { nome: 'Ricetta ripetibile (RR)', ricetta: true,
    spiegazione: 'Valida 6 mesi, fino a 10 erogazioni; se il medico prescrive più di una confezione non è ripetibile (art. 88 D.Lgs. 219/2006).' },
  RNR: { nome: 'Ricetta non ripetibile (RNR)', ricetta: true,
    spiegazione: 'Una ricetta per ogni erogazione, valida 30 giorni escluso quello di emissione; la ricetta si trattiene (art. 89 D.Lgs. 219/2006).' },
  RRL: { nome: 'Ricetta limitativa ripetibile (RRL)', ricetta: true,
    spiegazione: 'Prescrizione di centro ospedaliero o dello specialista indicato da AIFA; ripetibile come la RR.' },
  RNRL: { nome: 'Ricetta limitativa non ripetibile (RNRL)', ricetta: true,
    spiegazione: 'Prescrizione di centro ospedaliero o dello specialista indicato da AIFA, da rinnovare volta per volta.' },
  RMR: { nome: 'Ricetta ministeriale a ricalco (RMR)', ricetta: true,
    spiegazione: 'Modulo ministeriale a ricalco (DM 10/03/2006): un solo medicinale, terapia fino a 30 giorni, validità 30 giorni; documento del ritirante.' },
  OSP: { nome: 'Uso ospedaliero (OSP)', ricetta: true, nonVendibile: true,
    spiegazione: 'Riservato all\'ospedale: non dispensabile al pubblico in farmacia (art. 92 D.Lgs. 219/2006).' },
  USPL: { nome: 'Uso esclusivo dello specialista (USPL)', ricetta: true, nonVendibile: true,
    spiegazione: 'Utilizzabile solo dallo specialista: non dispensabile al pubblico in farmacia.' },
};

// ── Sezione della Tabella dei medicinali (DPR 309/90) ────────────────────
// Principi attivi dei medicinali stupefacenti/psicotropi (radici, minuscole
// senza accenti). Pregabalin, gabapentin, lacosamide NON ci sono (sostanze in
// tab. V ma medicinali fuori dalla Tabella dei medicinali); cannabidiolo nemmeno
// (Epidyolex non e' stupefacente: le composizioni di CBD da estratti di cannabis
// non sono medicinali AIFA).
const _FAR_STUPEFACENTI = [
  // oppioidi
  'morfin', 'ossicodon', 'oxicodon', 'idromorfon', 'fentanil', 'fentanyl', 'sufentanil', 'remifentanil',
  'alfentanil', 'metadon', 'levometadon', 'buprenorfin', 'codein', 'diidrocodein', 'idrocodon',
  'ossimorfon', 'tapentadol', 'tramadol', 'petidin', 'difenossilat', 'difenossin',
  // stimolanti, anestetici
  'metilfenidat', 'lisdexamfetamin', 'dexamfetamin', 'ketamin', 'esketamin',
  // benzodiazepine e Z-drugs
  'alprazolam', 'lorazepam', 'bromazepam', 'delorazepam', 'lormetazepam', 'diazepam', 'clonazepam',
  'triazolam', 'zolpidem', 'zopiclon', 'zaleplon', 'oxazepam', 'temazepam', 'flurazepam', 'prazepam',
  'bentazepam', 'etizolam', 'brotizolam', 'nitrazepam', 'midazolam', 'remimazolam', 'clordiazepossid',
  'clorazepat', 'clobazam', 'ketazolam', 'pinazepam', 'clotiazepam', 'quazepam', 'flunitrazepam', 'estazolam',
  // barbiturici, GHB, cannabinoidi
  'fenobarbital', 'barbexaclon', 'pentazocin', 'oxibat', 'idrossibutirr', 'tetraidrocannabinol',
  'dronabinol', 'nabilon', 'nabiximol',
];
const _FAR_SEZ_B = ['oxibat', 'idrossibutirr', 'tetraidrocannabinol', 'dronabinol', 'nabilon', 'nabiximol'];
const _FAR_SEZ_C = ['fenobarbital', 'barbexaclon', 'pentazocin'];
// Composizioni entrate in sez. D dopo il 15/06/2009: documento del ritirante sulla
// ricetta bianca e conservazione 2 anni (art. 45 c. 6-bis DPR 309/90). O.M. 16/6/2009
// (GU 141) come modificata dall'O.M. 8/10/2009 (GU 246), c. 1-bis: fentanyl,
// idrocodone, idromorfone, morfina, ossimorfone non parenterali a qualsiasi dose;
// ossicodone orale oltre 10 mg per unita' (rettale oltre 20 mg); codeina e
// diidrocodeina oltre 100 mg; buprenorfina transdermica. Poi tramadolo (DL 36/2014),
// tapentadolo, remimazolam. Conferma: scheda UFI Oxycontin 20 mg (23/12/2026).
const _FAR_SEZ_D_POST_2009 = ['tramadol', 'tapentadol', 'remimazolam',
  'fentanil', 'fentanyl', 'idrocodon', 'idromorfon', 'morfin', 'ossimorfon'];
// Allegato III-bis (terapia del dolore): anche le forme parenterali (sez. A) si
// possono prescrivere su ricetta SSN, anche dematerializzata, con esenzione TDL01
// (art. 43 c. 4-bis DPR 309/90; UFI, Contramal fiale, 23/12/2026).
const _FAR_ALLEGATO_III_BIS = ['buprenorfin', 'codein', 'diidrocodein', 'fentanil', 'fentanyl', 'idrocodon',
  'idromorfon', 'metadon', 'morfin', 'ossicodon', 'oxicodon', 'ossimorfon', 'tapentadol', 'tramadol'];

function _farTesto(t) {
  return String(t == null ? '' : t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function _farContiene(principi, radici) {
  const parole = _farTesto(principi.join(' ')).split(/[^a-z]+/).filter(Boolean);
  return radici.some(r => parole.some(p => p.startsWith(r)));
}

const SEZIONI_STUPEFACENTI = {
  A: 'Ricetta a ricalco, registro di entrata/uscita, documento del ritirante, conservazione 2 anni; validità 30 giorni.',
  B: 'Ricetta non ripetibile trattenuta, validità 30 giorni; registro di entrata/uscita e conservazione 2 anni; niente documento del ritirante.',
  C: 'Ricetta non ripetibile trattenuta, validità 30 giorni; registro di entrata/uscita e conservazione 2 anni; niente documento del ritirante.',
  D: 'Ricetta non ripetibile trattenuta, validità 30 giorni; niente registro.',
  E: 'Ricetta ripetibile: validità 30 giorni, al massimo 3 erogazioni in tutto; se il medico prescrive più di una confezione non è ripetibile. Niente documento del ritirante.',
};

// principi: ['MORFINA SOLFATO'], regimi: ['RNR'] -> null se non stupefacente,
// altrimenti { sezione: 'A'..'E' | null, testo, documento: bool|null }.
// La sezione dipende dal MEDICINALE (forma/dose), non solo dalla sostanza: la
// si ricava dal regime AIFA della confezione (ricalco = A; RNR = D; RR = E)
// salvo GHB/cannabinoidi (B) e barbiturici (C), come nel prompt.
// Dose per unita' (mg) del principio oppioide dalla descrizione AIFA ("20 mg ,325 mg
// COMPRESSA", "500 mg/30 mg", "10 mg/ml SOLUZIONE"): l'ordine delle dosi non segue
// quello dei principi, quindi si scartano quelle del paracetamolo (>= 200 mg) e si
// prende la piu' alta (nel Targin l'ossicodone e' il doppio del naloxone).
// null se non leggibile. perMl: dose per ml (soluzioni: 2,5% p/v = 25 mg/ml).
function _farDoseOppioide(pp, forma) {
  const t = _farTesto(forma);
  const perMl = /mg\s*\/\s*ml/.test(t);
  let dosi = [...t.matchAll(/(\d+(?:\.\d+)?)\s*mg(?!\s*\/\s*h)/g)].map(m => parseFloat(m[1]));
  // Con un altro principio attivo la dose non si attribuisce, salvo paracetamolo e
  // ibuprofene (dosi da 200 mg in su) e naloxone (dose minore dell'ossicodone)
  const noti = ['ossicodon', 'oxicodon', 'codein', 'diidrocodein', 'naloxon', 'paracetamol', 'ibuprofen'];
  if (!pp.every(p => _farContiene([p], noti))) return null;
  if (_farContiene(pp, ['paracetamol', 'ibuprofen'])) dosi = dosi.filter(d => d < 200);
  if (!dosi.length) return null;
  return { dose: Math.max(...dosi), perMl, rettale: /suppost|rettal/.test(t) };
}
// true = entrata dopo il 15/6/2009; false = prima; null = dipende dalla dose (non letta)
function _farSezDPost2009(pp, forma) {
  if (_farContiene(pp, _FAR_SEZ_D_POST_2009)) return true;
  const t = _farTesto(forma);
  if (_farContiene(pp, ['buprenorfin'])) return /transderm|cerott/.test(t);
  const soglia = (unita, rettale) => {
    const d = _farDoseOppioide(pp, forma);
    if (!d) return null;
    if (d.perMl) return d.dose > 25;
    return d.dose > (d.rettale ? rettale : unita);
  };
  if (_farContiene(pp, ['ossicodon', 'oxicodon'])) return soglia(10, 20);
  if (_farContiene(pp, ['codein', 'diidrocodein'])) return soglia(100, 100);
  return false;
}

function farmaciSezioneStupefacenti(principi, regimi, forma = '') {
  const pp = (principi || []).filter(Boolean);
  const rr = regimi || [];
  if (!pp.length || !_farContiene(pp, _FAR_STUPEFACENTI)) return null;
  const esito = (sezione, documento) => ({
    sezione,
    documento,
    testo: sezione ? SEZIONI_STUPEFACENTI[sezione]
      : 'Medicinale con sostanza stupefacente o psicotropa: verificare la sezione nella Tabella dei medicinali (DPR 309/90).',
  });
  if (rr.includes('RMR')) {
    const r = esito('A', true);
    r.allegatoIIIbis = _farContiene(pp, _FAR_ALLEGATO_III_BIS);
    return r;
  }
  if (_farContiene(pp, _FAR_SEZ_B)) return esito('B', false);
  if (_farContiene(pp, _FAR_SEZ_C)) return esito('C', false);
  if (rr.includes('RNR') || rr.includes('RNRL')) {
    const post2009 = _farSezDPost2009(pp, forma);
    const r = esito('D', post2009);
    r.allegatoIIIbis = _farContiene(pp, _FAR_ALLEGATO_III_BIS);
    r.testo += post2009 === true
      ? ' Composizione entrata in sez. D dopo il 15/06/2009 (O.M. 16/6/2009 e 8/10/2009): su ricetta bianca documento del ritirante e conservazione 2 anni; su ricetta SSN niente documento (art. 45 c. 6-bis DPR 309/90).'
      : post2009 === false
        ? ' Niente documento del ritirante (composizione in sez. D prima del 15/06/2009); conservazione 6 mesi.'
        : ' Documento e conservazione dipendono dalla dose (O.M. 8/10/2009): ossicodone oltre 10 mg per unità (rettale oltre 20 mg), codeina o diidrocodeina oltre 100 mg → su ricetta bianca documento del ritirante e 2 anni; dosi minori → niente documento, 6 mesi.';
    return r;
  }
  if (rr.includes('RR') || rr.includes('RRL')) return esito('E', false);
  return esito(null, null);
}

// ── Classe di rimborsabilita' ────────────────────────────────────────────
function farmaciClasse(codice, pianoTerapeutico) {
  const c = String(codice || '').trim();
  const pt = pianoTerapeutico ? ' con piano terapeutico' : '';
  if (c === 'A') return { codice: 'A', ssn: true,
    testo: `Classe A: a carico del SSN su ricetta SSN${pt}; su ricetta bianca a pagamento.` };
  if (c === 'H') return { codice: 'H', ssn: false,
    testo: 'Classe H: a carico del SSN solo in ospedale o in distribuzione diretta, non su ricetta SSN in farmacia.' };
  if (/^cnn$/i.test(c)) return { codice: 'C(nn)', ssn: false,
    testo: 'Classe C(nn): non ancora valutata per la rimborsabilità, a carico dell\'assistito.' };
  if (/^c/i.test(c)) return { codice: c, ssn: false, testo: `Classe ${c}: a carico dell'assistito.` };
  return { codice: c || '?', ssn: false, testo: 'Classe di rimborsabilità non indicata da AIFA.' };
}

// ── Risposta AIFA -> prodotti ────────────────────────────────────────────
function _farPulisci(t) {
  return String(t == null ? '' : t).replace(/["“”«»]/g, ' ').replace(/\s+/g, ' ').trim();
}
function _farSi(v) { return v === 1 || v === '1' || v === true; }

// { totale, pagine, pagina, prodotti: [{ nome, forma, principi, atc, pt,
//   confezioni: [{ aic, descrizione, regimi, classe, pt, inCommercio, carente,
//   importazioneParallela }] }] }
function prodottiDaRispostaAifa(json) {
  const d = json && json.data;
  if (!d || !Array.isArray(d.content)) {
    throw new Error('Risposta AIFA in un formato inatteso: la ricerca online va aggiornata.');
  }
  const prodotti = d.content.map(c => {
    const principi = Array.isArray(c.principiAttiviIt) ? c.principiAttiviIt.filter(Boolean) : [];
    return {
      nome: _farPulisci(c.medicinale && c.medicinale.denominazioneMedicinale),
      forma: _farPulisci(c.descrizioneFormaDosaggio),
      formaFarmaceutica: _farPulisci(c.formaFarmaceutica),
      principi,
      atc: Array.isArray(c.codiceAtc) ? c.codiceAtc.filter(Boolean).join(', ') : '',
      pt: _farSi(c.pianoTerapeutico),
      confezioni: (Array.isArray(c.confezioni) ? c.confezioni : []).map(x => ({
        aic: String(x.aic || '').padStart(9, '0'),
        descrizione: _farPulisci(x.denominazionePackage),
        regimi: (Array.isArray(x.classiFornitura) ? x.classiFornitura : []).map(r => String(r).trim().toUpperCase()).filter(Boolean),
        classe: String(x.classeRimborsabilita || '').trim(),
        pt: _farSi(x.pianoTerapeutico),
        inCommercio: _farSi(x.flagCommercio),
        carente: _farSi(x.flagCarenza),
        importazioneParallela: Boolean(x.denImportazioneParallela || x.aic6ImportazioneParallela),
      })),
    };
  });
  return {
    totale: Number(d.totalElements) || prodotti.length,
    pagine: Number(d.totalPages) || 1,
    pagina: Number(d.number) || 0,
    prodotti: _farInCommercioPrima(prodotti),
  };
}

// Prima i prodotti con almeno una confezione in commercio (stabile).
function _farInCommercioPrima(prodotti) {
  return prodotti
    .map((p, i) => ({ p, i, c: p.confezioni.some(x => x.inCommercio) ? 0 : 1 }))
    .sort((a, b) => a.c - b.c || a.i - b.i)
    .map(o => o.p);
}

// Stesso nome e stessa forma = un solo prodotto: l'AIFA da' un risultato per
// ogni importatore parallelo (Voltaren 100 mg supposta 7 volte). Le confezioni
// si sommano (senza AIC doppi), principi e ATC si uniscono.
function farmaciUnisciProdotti(prodotti) {
  const chiave = p => `${p.nome}|${String(p.forma).toLowerCase().replace(/,/g, '.').replace(/\s+/g, ' ')}`;
  const uniti = new Map();
  for (const p of prodotti) {
    const k = chiave(p);
    const u = uniti.get(k);
    if (!u) {
      uniti.set(k, { ...p, principi: [...p.principi], confezioni: [...p.confezioni] });
      continue;
    }
    const aic = new Set(u.confezioni.map(c => c.aic));
    u.confezioni.push(...p.confezioni.filter(c => !aic.has(c.aic)));
    for (const pa of p.principi) if (!u.principi.includes(pa)) u.principi.push(pa);
    const atc = new Set([u.atc, p.atc].join(', ').split(', ').filter(Boolean));
    u.atc = [...atc].join(', ');
    u.pt = u.pt || p.pt;
  }
  return _farInCommercioPrima([...uniti.values()]);
}

// L'AIFA cerca solo per nome: le altre parole ("gel", "15", "supposte") le
// applico qui su nome, forma e forma farmaceutica. pertinenti = i prodotti con
// tutte le parole; se nessuno le ha (o si cerca un AIC) sono pertinenti tutti.
// Numeri a parola intera ("15" non trova "1.5" ne' "150"), testo anche dentro
// le parole ("gel" trova "emulgel").
function farmaciPertinenti(prodotti, testo) {
  const t = String(testo || '').trim();
  if (/^\d{9}$/.test(t)) return { pertinenti: prodotti, altri: [] };
  const norm = s => _farTesto(s).replace(/(\d),(\d)/g, '$1.$2');
  const parole = norm(t).split(/[^a-z0-9.]+/).map(p => p.replace(/^\.+|\.+$/g, '')).filter(p => p.length >= 2 || /^\d$/.test(p));
  if (!parole.length) return { pertinenti: prodotti, altri: [] };
  const ha = p => {
    const testoP = norm(`${p.nome} ${p.forma} ${p.formaFarmaceutica || ''}`);
    const numeri = (testoP.match(/\d+(?:\.\d+)?/g) || []).map(n => String(Number(n)));
    return parole.every(w => (/^\d+(?:\.\d+)?$/.test(w) ? numeri.includes(String(Number(w))) : testoP.includes(w)));
  };
  const pertinenti = prodotti.filter(ha);
  if (!pertinenti.length) return { pertinenti: prodotti, altri: [] };
  return { pertinenti, altri: prodotti.filter(p => !pertinenti.includes(p)) };
}

// ── Esito per una confezione ─────────────────────────────────────────────
// ricetta.livello: 'no' (senza ricetta) | 'si' | 'ricalco' | 'non-vendibile' | 'ignoto'
function farmaciRicetta(regimi) {
  const noti = (regimi || []).filter(r => REGIMI_FORNITURA[r]);
  if (!noti.length) return { livello: 'ignoto', titolo: 'Regime di dispensazione non indicato da AIFA' };
  if (noti.includes('RMR')) return { livello: 'ricalco', titolo: 'Serve la ricetta a ricalco (RMR)' };
  const vendibili = noti.filter(r => !REGIMI_FORNITURA[r].nonVendibile);
  if (!vendibili.length) return { livello: 'non-vendibile', titolo: 'Non dispensabile al pubblico in farmacia' };
  if (vendibili.every(r => !REGIMI_FORNITURA[r].ricetta)) return { livello: 'no', titolo: 'Senza ricetta' };
  return { livello: 'si', titolo: 'Serve la ricetta' };
}

// dpc: { cerca(riga), contingentato(riga) } (dpc-core.js); senza, niente DPC.
function farmaciEsitoConfezione(conf, prodotto, dpc) {
  const ricetta = farmaciRicetta(conf.regimi);
  const regimi = conf.regimi.map(codice => ({ codice, ...(REGIMI_FORNITURA[codice] || { nome: codice, spiegazione: '' }) }));
  const classe = farmaciClasse(conf.classe, conf.pt);
  const stupefacente = farmaciSezioneStupefacenti(prodotto.principi, conf.regimi, `${prodotto.forma} ${prodotto.formaFarmaceutica || ''}`);
  let dpcEsito = null;
  // La DPC riguarda i farmaci di classe A erogati su ricetta SSN.
  if (dpc && classe.codice === 'A' && ricetta.livello !== 'non-vendibile') {
    const riga = { farmaco: `${prodotto.nome} ${prodotto.forma} ${conf.descrizione}`, aic: conf.aic, principio_attivo: prodotto.principi.join(' / ') };
    const t = dpc.cerca(riga);
    if (t) {
      const cont = dpc.contingentato ? dpc.contingentato(riga) : null;
      dpcEsito = {
        confezione: t.livello === 'aic',
        esaurimento: Boolean(t.esaurimento),
        contingentato: cont ? cont.nome : '',
      };
    }
  }
  // Isotretinoina per uso sistemico (non le forme topiche): programma AIFA, 7 giorni
  const isotretinoina = _farContiene(prodotto.principi, ['isotretinoin'])
    && /capsul|compress|oral/.test(_farTesto(`${prodotto.forma} ${prodotto.formaFarmaceutica || ''}`));
  // Alprostadil intracavernoso in flaconcino (Caverject 10/20 mcg/ml): dichiarazione del
  // medico sulla ricetta; l'RCP delle cartucce a doppia camera non la prevede
  const dichiarazioneInformazioni = /caverject/.test(_farTesto(prodotto.nome || ''))
    && _farContiene(prodotto.principi, ['alprostadil'])
    && /iniettabil/.test(_farTesto(`${prodotto.forma} ${prodotto.formaFarmaceutica || ''}`))
    && !/cartucc/.test(_farTesto(conf.descrizione || ''));
  return { ricetta, regimi, classe, pt: conf.pt, stupefacente, dpc: dpcEsito,
    ...(isotretinoina ? { isotretinoina: true } : {}),
    ...(_farContiene(prodotto.principi, ['acitretin']) ? { acitretina: true } : {}),
    ...(dichiarazioneInformazioni ? { dichiarazioneInformazioni: true } : {}) };
}

// Testo DPC per l'utente (regione = nome dell'elenco, es. 'Liguria').
function farmaciTestoDpc(dpc, regione) {
  if (!dpc) return '';
  const r = regione ? ` ${regione}` : '';
  let t = dpc.confezione
    ? `In DPC${r}: confezione nell'elenco regionale. Su ricetta SSN si eroga in distribuzione per conto.`
    : `Principio attivo in DPC${r}: su ricetta SSN si eroga in distribuzione per conto (questa confezione non è nell'elenco: verificare il marchio).`;
  if (dpc.esaurimento) t += ' Ad esaurimento scorte.';
  if (dpc.contingentato) t += ` Contingentato: al massimo una confezione per ricetta (${dpc.contingentato}).`;
  return t;
}

// Raggruppa le confezioni con lo stesso esito (per non ripetere 9 volte "RR,
// classe A" su Xarelto): [{ chiave, esito, confezioni }]. Le confezioni non in
// commercio finiscono a parte (nonInCommercio) e non contano se ce n'e' almeno
// una in commercio.
function farmaciRaggruppa(prodotto, dpc) {
  const inComm = prodotto.confezioni.filter(c => c.inCommercio);
  const fuori = prodotto.confezioni.filter(c => !c.inCommercio);
  const daMostrare = inComm.length ? inComm : fuori;
  const gruppi = new Map();
  for (const c of daMostrare) {
    const esito = farmaciEsitoConfezione(c, prodotto, dpc);
    const chiave = JSON.stringify([c.regimi, esito.classe.codice, esito.pt, esito.stupefacente && esito.stupefacente.sezione, esito.dpc, !!esito.dichiarazioneInformazioni]);
    if (!gruppi.has(chiave)) gruppi.set(chiave, { chiave, esito, confezioni: [] });
    gruppi.get(chiave).confezioni.push(c);
  }
  return {
    gruppi: [...gruppi.values()],
    soloNonInCommercio: !inComm.length && fuori.length > 0,
    nonInCommercio: inComm.length ? fuori : [],
  };
}

// fetch iniettato (test). L'AIFA restituisce 10 risultati per pagina e ordina
// solo per nome: scarico la prima pagina, poi le altre insieme (al massimo
// maxPagine), e unisco i doppioni. troncato = c'erano altre pagine.
async function farmaciCercaAifa(input, { fetch: f = globalThis.fetch, maxPagine = 10, timeoutMs = 15000 } = {}) {
  const testo = farmaciTestoRicerca(input);
  if (!testo) return { testo, totale: 0, prodotti: [], troncato: false };
  const prima = await _farPaginaAifa(testo, 0, f, timeoutMs);
  const ultime = Math.min(prima.pagine, maxPagine);
  const altre = await Promise.all(Array.from({ length: Math.max(0, ultime - 1) }, (_, i) => _farPaginaAifa(testo, i + 1, f, timeoutMs)));
  const uniti = farmaciUnisciProdotti([prima, ...altre].flatMap(r => r.prodotti));
  const aic = /^\d{9}$/.test(testo) ? testo : '';
  return {
    testo,
    aic,
    totale: prima.totale,
    prodotti: aic ? farmaciSoloAic(uniti, aic) : uniti,
    troncato: prima.pagine > ultime,
  };
}

// Ricerca per codice (AIC digitato o letto dal lettore di codici a barre): solo
// quella confezione, non le altre della stessa forma. Se l'AIFA non la
// restituisce, nessun risultato (meglio "non trovato" di una confezione diversa).
function farmaciSoloAic(prodotti, aic) {
  return prodotti
    .map(p => ({ ...p, confezioni: p.confezioni.filter(c => c.aic === aic) }))
    .filter(p => p.confezioni.length);
}

async function _farPaginaAifa(testo, pagina, f, timeoutMs) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await f(farmaciUrlRicerca(testo, pagina), { headers: { Accept: 'application/json' }, signal: ctrl ? ctrl.signal : undefined });
  } catch (e) {
    throw new Error('AIFA non raggiungibile: controlla la connessione e riprova.');
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`AIFA ha risposto con un errore (HTTP ${res.status}): riprova tra poco.`);
  let json;
  try { json = await res.json(); } catch (e) {
    throw new Error('Risposta AIFA non leggibile: riprova tra poco.');
  }
  return prodottiDaRispostaAifa(json);
}

// ── Foto della confezione: prompt e lettura della risposta di Gemini ─────
const FARMACI_PROMPT_FOTO = `Sei un lettore di confezioni di medicinali italiani. Dalla foto (scatola, blister, flacone o ricetta) leggi il medicinale principale.
Rispondi SOLO con JSON: {"nome": "", "dosaggio": "", "aic": "", "principio_attivo": "", "forma": "", "confezione": ""}
- nome: nome commerciale come stampato (es. "Tachipirina", "Xarelto", "Amoxicillina Teva"); vuoto se non leggibile.
- dosaggio: es. "1000 mg", "20 mg"; vuoto se non leggibile.
- aic: codice AIC di 9 cifre (spesso dopo "AIC n." o "A.I.C."), solo cifre; vuoto se non leggibile. Non inventarlo: niente codici a barre interpretati a occhio.
- principio_attivo: come stampato; vuoto se non leggibile.
- forma: forma farmaceutica come stampata (es. "granulato per sospensione orale", "gel", "compresse rivestite con film", "supposte", "sciroppo", "collirio"); vuoto se non leggibile.
- confezione: contenuto della confezione come stampato (es. "30 bustine", "tubo da 50 g", "20 compresse"); vuoto se non leggibile.
Non aggiungere altro testo.`;

function farmaciDaFoto(raw) {
  let j;
  try { j = JSON.parse(String(raw || '').replace(/```json|```/g, '').trim()); } catch (e) { return null; }
  if (!j || typeof j !== 'object') return null;
  const s = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  const aic = s(j.aic).replace(/\D/g, '');
  const out = { nome: s(j.nome), dosaggio: s(j.dosaggio), aic: aic.length === 9 ? aic : '', principio_attivo: s(j.principio_attivo) };
  if (!out.nome && !out.aic && !out.principio_attivo) return null;
  // forma e confezione solo se lette (servono a scegliere tra le forme)
  if (s(j.forma)) out.forma = s(j.forma);
  if (s(j.confezione)) out.confezione = s(j.confezione);
  return out;
}

// Parole della forma letta dalla foto, confrontate senza le vocali finali
// ("compresse" = "compressa", "bustine" = "bustina", "fiale" = "fiala").
const _FAR_PAROLE_FORMA_VUOTE = new Set(['per', 'con', 'da', 'di', 'del', 'della', 'in', 'uso', 'mg', 'ml', 'mcg']);
function _farRadiciForma(testo) {
  return _farTesto(testo).split(/[^a-z]+/)
    .filter(w => w.length >= 2 && !_FAR_PAROLE_FORMA_VUOTE.has(w))
    .map(w => (w.length >= 4 ? w.replace(/[aeiou]+$/, '') : w));
}

// Dopo la foto restano in cima solo le forme che corrispondono a quanto letto,
// le altre vanno dietro il pulsante:
// 1) forma e confezione: piu' parole in comune (nella forma AIFA o nelle
//    descrizioni delle confezioni: l'AIFA scrive "GRANULATO" nella forma e
//    "30 BUSTINE" nella confezione); a parita', la forma senza parole in piu'
//    ("compresse" -> "Compressa", non "Compressa orodispersibile");
// 2) dosaggio (prova al banco del 21/12/2026: "Tachipirina 500 mg compresse"
//    mostrava anche il 1000 mg).
// Ogni passo si salta se non trova nulla (forma o dosaggio letti male).
function farmaciPertinentiFoto(prodotti, letto) {
  let pertinenti = prodotti;
  const cercate = [...new Set(_farRadiciForma(letto ? `${letto.forma || ''} ${letto.confezione || ''}` : ''))];
  if (cercate.length) {
    const punti = prodotti.map(p => {
      const radici = new Set(_farRadiciForma([p.forma, p.formaFarmaceutica, ...p.confezioni.map(c => c.descrizione)].join(' ')));
      const trovate = cercate.filter(r => radici.has(r)).length;
      if (!trovate) return null;
      const inPiu = _farRadiciForma(p.formaFarmaceutica || p.forma).filter(r => !cercate.includes(r)).length;
      return trovate * 100 - inPiu;
    });
    const validi = punti.filter(x => x !== null);
    if (validi.length) {
      const max = Math.max(...validi);
      pertinenti = prodotti.filter((_, i) => punti[i] === max);
    }
  }
  const dose = _farNumeroDosaggio(letto && letto.dosaggio);
  if (dose) {
    const conDose = pertinenti.filter(p => _farHaDosaggio(p, dose));
    if (conDose.length) pertinenti = conDose;
  }
  if (pertinenti === prodotti) return { pertinenti: prodotti, altri: [] };
  return { pertinenti, altri: prodotti.filter(p => !pertinenti.includes(p)) };
}

// Cosa cercare dopo la foto: AIC se letto, altrimenti il nome, altrimenti il
// principio attivo.
function farmaciRicercaDaFoto(letto) {
  if (!letto) return '';
  return letto.aic || letto.nome || letto.principio_attivo || '';
}

// Primo numero del dosaggio ("0,5 mg" -> "0.5"); '' se non c'e'.
function _farNumeroDosaggio(dosaggio) {
  const num = String(dosaggio || '').replace(',', '.').match(/\d+(?:\.\d+)?/);
  return num ? String(Number(num[0])) : '';
}
// Il numero compare (a numero intero) nella forma del prodotto ("500 mg COMPRESSA").
function _farHaDosaggio(p, n) {
  return (String(p.forma).replace(/,/g, '.').match(/\d+(?:\.\d+)?/g) || []).some(x => String(Number(x)) === n);
}

// Dosaggio letto dalla foto ("20 mg", "0,5 mg"): i prodotti con quel dosaggio
// nella forma vanno in cima (stabile), gli altri restano visibili sotto.
function farmaciOrdinaPerDosaggio(prodotti, dosaggio) {
  const n = _farNumeroDosaggio(dosaggio);
  if (!n) return prodotti;
  const ha = p => _farHaDosaggio(p, n);
  return prodotti.map((p, i) => ({ p, i, k: ha(p) ? 0 : 1 }))
    .sort((a, b) => a.k - b.k || a.i - b.i).map(o => o.p);
}

// ── Adempimenti del farmacista ───────────────────────────────────────────
// Richiesta del 21/12/2026. Ogni voce: { testo, fonte, tipo } con tipo
// 'obbligo' (norma), 'buona-pratica' (scelta dell'utente: data e timbro su
// RR/RNR comuni, non previsti dal D.Lgs. 219/2006), 'ssn' (solo su ricetta SSN),
// 'nota'. Fonti verificate il 21/12/2026: art. 88-94 D.Lgs. 219/2006 su
// Normattiva; art. 43, 45, 60 DPR 309/90 e riepilogo Federfarma "Medicinali
// stupefacenti - Riepilogo normativa e adempimenti" (Drive). Il prezzo
// praticato va annotato solo sulle preparazioni magistrali: qui non compare.
// L'elenco non copre tutti i casi (preparazioni magistrali, veterinaria,
// requisiti della ricetta SSN): lo dice la pagina.
const _FAR_FONTI = {
  art88: 'art. 88 c. 3 D.Lgs. 219/2006',
  art89: 'art. 89 c. 3 D.Lgs. 219/2006',
  art92: 'art. 92 D.Lgs. 219/2006',
  art93: 'art. 93 D.Lgs. 219/2006',
  art94: 'art. 94 D.Lgs. 219/2006',
  ricalco: 'art. 43 DPR 309/90; DM 10/03/2006',
  art43c4bis: 'art. 43 c. 4-bis DPR 309/90 (L. 38/2010)',
  om2009: 'art. 45 c. 6-bis DPR 309/90; O.M. 16/6/2009 e 8/10/2009',
  // isotretinoina sistemica (scheda UFI Isotretinoina DIFA, 23/12/2026)
  // Caverject in flaconcino (non le cartucce): RCP par. 4.2 (testo AIFA dal 07/11/2026)
  caverject: 'RCP Caverject 10 e 20 microgrammi/ml, par. 4.2 (testo AIFA disponibile dal 07/11/2026)',
  acitretina: 'RCP Neotigason, par. 4.2 "Prescrizione e restrizioni della dispensazione" (testo AIFA disponibile dall\'11/04/2021)',
  isotretinoina: 'Nota informativa AIFA 03/2009 (modulo di prescrizione, GU 43/2009); programma di prevenzione del rischio teratogeno (GU 261/2005)',
  documentoRicalco: 'DM 10/03/2006; riepilogo Federfarma stupefacenti',
  art45c3: 'art. 45 c. 3 DPR 309/90',
  art45c4: 'art. 45 c. 4 DPR 309/90',
  art45c5: 'art. 45 c. 5 DPR 309/90',
  art45c6bis: 'art. 45 c. 6-bis DPR 309/90',
  art45c10bis: 'art. 45 c. 10-bis DPR 309/90',
  art60: 'art. 60 DPR 309/90',
  federfarma: 'riepilogo Federfarma stupefacenti',
  buonaPratica: 'buona pratica (non prevista dal D.Lgs. 219/2006)',
  dem: 'ricetta dematerializzata: DM 2/11/2011 (NRE) e DM 30/12/2020 (NRBE)',
  demStupe: 'circ. Federfarma 245 e 249/2026',
  aifaPt: 'AIFA: piano terapeutico previsto per la confezione',
  dpc: 'elenco DPC della Regione',
  // Guida pratica per il farmacista (FOFI, 2010): elementi obbligatori della ricetta
  regolaritaRR: 'art. 88 D.Lgs. 219/2006; Guida pratica per il farmacista FOFI',
  // ricetta SSN: codice fiscale dell'assistito (Sistema Tessera Sanitaria)
  cfSsn: 'art. 50 DL 269/2003, conv. L. 326/2003 (Sistema Tessera Sanitaria)',
  // ricetta SSN: validita' e adempimenti di spedizione, come nel prompt della verifica
  ssnValidita: 'disciplina della ricetta SSN (come nella verifica ricetta)',
  ssnSpedizione: 'convenzione farmaceutica nazionale (DPR 371/1998)',
  // Tab. 5 FU: norma tecnica della non ripetibile, anche per il numero di confezioni (FCR Informa)
  regolaritaRNR: 'art. 89 D.Lgs. 219/2006; Tab. 5 Farmacopea Ufficiale; Guida pratica per il farmacista FOFI',
  // Il Consiglio di Stato ha limitato l'obbligo dell'art. 37 alle galeniche
  prezzo: 'buona pratica per le specialità: obbligatorio solo sulle ricette di preparazioni galeniche (art. 37 R.D. 1706/1938; Cons. Stato sent. 5574/2009)',
};

// Primo adempimento: la regolarità formale della ricetta (22/12/2026). Ripetibile
// (anche sez. E): data e firma; non ripetibile (anche sez. B, C, D): anche paziente
// e medico. La sez. A ha il suo controllo della ricetta a ricalco.
function _farRegolarita(codici, s) {
  if (s && s.sezione === 'A') return null;
  // sez. E: decide il regime AIFA (di solito RR, ma puo' essere RNR)
  const daCodici = codici.some(c => c === 'RNR' || c === 'RNRL' || c === 'RMR');
  const nonRipetibile = s && s.sezione && s.sezione !== 'E' ? true : daCodici;
  const dem = ' Sul promemoria dematerializzato la firma è sostituita dal codice fiscale del medico e dal codice di autenticazione.';
  return nonRipetibile
    ? { testo: 'Controllare la regolarità della ricetta: nome e cognome o codice fiscale del paziente (le sole iniziali se serve riservatezza), medico prescrittore chiaramente indicato, medicinale con dosaggio (se ne esiste più di uno), forma farmaceutica, numero di unità per confezione (se ne esiste più di una) e numero di confezioni, data di redazione e firma del medico.' + dem, fonte: _FAR_FONTI.regolaritaRNR, tipo: 'obbligo' }
    : { testo: 'Controllare la regolarità della ricetta: data di redazione (da cui decorre la validità) e firma del medico.' + dem, fonte: _FAR_FONTI.regolaritaRR, tipo: 'obbligo' };
}

function _farAdempimentiStupefacente(s, classe) {
  const F = _FAR_FONTI;
  const a = (testo, fonte, tipo = 'obbligo') => ({ testo, fonte, tipo });
  const dataTimbro = fonte => a('Annotare la data di spedizione e apporre il timbro della farmacia.', fonte);
  const frazionata = a('Consegna ridotta o frazionata (su richiesta del cliente): annotare sulla ricetta le confezioni consegnate e, se la consegna è ridotta, avvisare il medico.', F.art45c10bis);
  const dem = a('Ricetta bianca dematerializzata (ammessa per le sez. B–E dal 23/11/2026): conservazione e annotazioni sul Sistema TS, tramite il gestionale.', F.demStupe, 'nota');
  if (s.sezione === 'A') return [
    // CF solo se mutuabile (scelta dell'utente del 22/12/2026); elementi dell'art. 43 c. 1
    // come nella scheda UFI (23/12/2026)
    a('Controllare la ricetta a ricalco: cognome e nome del paziente (il codice fiscale solo se la ricetta è a carico del SSN); dose, posologia e modo di somministrazione; indirizzo e telefono professionali del medico; data, firma e timbro personale del medico; un solo medicinale e al massimo 30 giorni di terapia' + (s.allegatoIIIbis ? ' (allegato III-bis: fino a 2 medicinali o 2 dosaggi).' : '.'), F.ricalco),
    ...(s.allegatoIIIbis ? [a('Medicinale dell\'allegato III-bis: solo per la terapia del dolore severo, non per il trattamento delle dipendenze, il medico può usare al posto del ricalco la ricetta SSN, anche dematerializzata, con esenzione TDL01.', F.art43c4bis)] : []),
    a('Chiedere un documento di riconoscimento a chi ritira e annotare sulla ricetta nome, cognome ed estremi del documento.', F.documentoRicalco),
    dataTimbro(F.art45c3),
    a('Scaricare la confezione sul registro di entrata e uscita stupefacenti.', F.art60),
    // ricalco: la farmacia trattiene la sua copia (UFI, Ritalin 23/12/2026)
    a('Conservare la copia trattenuta dalla farmacia 2 anni dall\'ultima registrazione sul registro.', F.art45c5),
    a('Consegnare all\'assistito la «copia assistito/prescrittore»; sulla ricetta SSN inviare la «copia SSN».', F.federfarma),
    frazionata,
  ];
  if (s.sezione === 'B' || s.sezione === 'C') return [
    a('Ritirare la ricetta (non ripetibile, valida 30 giorni).', F.art45c4),
    dataTimbro(F.art45c4),
    a('Scaricare la confezione sul registro di entrata e uscita stupefacenti.', F.art60),
    a('Conservare la ricetta 2 anni dall\'ultima registrazione sul registro (ricetta SSN: copia o fotocopia con la data di spedizione).', F.art45c5),
    a('Niente documento di chi ritira.', F.federfarma, 'nota'),
    frazionata,
    dem,
  ];
  if (s.sezione === 'D') {
    const out = [
      a('Ritirare la ricetta (non ripetibile, valida 30 giorni).', F.federfarma),
      dataTimbro(F.federfarma),
    ];
    // Limite dei 30 giorni: solo ricetta SSN (art. 43 c. 4-bis; art. 45 c. 3-bis);
    // in regime privato non si applica (UFI, Contramal compresse, 23/12/2026)
    // righe SSN solo per la classe A (come le altre righe 'ssn')
    if (s.allegatoIIIbis && classe && classe.codice === 'A') out.push(a('Su ricetta SSN: fino a 2 medicinali diversi o lo stesso medicinale in 2 dosaggi, per non più di 30 giorni di terapia; se la cura prescritta supera i 30 giorni, consegnare le confezioni per 30 giorni e avvisare il medico. Su ricetta bianca il limite dei 30 giorni di terapia non si applica.', F.art43c4bis, 'ssn'));
    // Bianca: niente limite dei 30 giorni, ma con la posologia si controlla la quantita'
    // (riepilogo Federfarma stupefacenti; scelta dell'utente del 23/12/2026)
    if (s.allegatoIIIbis) out.push(a('Su ricetta bianca, se il medico ha indicato la posologia: controllare che la quantità prescritta sia coerente con la posologia e con il foglietto illustrativo; se si sospetta abuso o uso improprio, segnalarlo alle Autorità competenti.', F.federfarma));
    if (s.documento) {
      // art. 45 c. 6-bis: "limitatamente alle ricette diverse da quella di cui al DM
      // 10 marzo 2006 o da quella del SSN" (come nel prompt della verifica). Il
      // modulo a ricalco ha una regola sua (documento sempre): non va detto "niente".
      out.push(a('Su ricetta bianca: chiedere un documento di riconoscimento a chi ritira e annotare sulla ricetta nome, cognome ed estremi del documento (composizione entrata in sez. D dopo il 15/06/2009).', F.art45c6bis));
      out.push(a('Su ricetta bianca: conservare la ricetta per 2 anni dalla data di spedizione.', F.art45c6bis));
      out.push(a('Su ricetta SSN: niente documento di chi ritira (art. 45 c. 6-bis).', F.art45c6bis, 'nota'));
    } else if (s.documento === null) {
      // dose non letta (ossicodone, codeina): le due regole, decide la dose (O.M. 8/10/2009)
      out.push(a('Su ricetta bianca, se la dose per unità supera la soglia (ossicodone oltre 10 mg, rettale oltre 20 mg; codeina o diidrocodeina oltre 100 mg): chiedere un documento a chi ritira, annotarne gli estremi sulla ricetta e conservarla 2 anni. Su ricetta SSN niente documento.', F.om2009));
      out.push(a('Con dosi minori: niente documento di chi ritira; conservare la ricetta 6 mesi dalla data di spedizione.', F.om2009));
    } else {
      out.push(a('Conservare la ricetta 6 mesi dalla data di spedizione.', F.federfarma));
      out.push(a('Niente documento di chi ritira (composizione in sez. D da prima del 15/06/2009).', F.art45c6bis, 'nota'));
    }
    out.push(a('Niente registro di entrata e uscita (solo sez. A, B e C).', F.art60, 'nota'), frazionata, dem);
    return out;
  }
  if (s.sezione === 'E') return [
    dataTimbro(F.federfarma),
    a('Ripetibile fino a 3 volte entro i 30 giorni di validità; se il medico prescrive più di una confezione non è ripetibile.', F.federfarma),
    a('Niente documento di chi ritira e niente registro.', F.federfarma, 'nota'),
    frazionata,
    dem,
  ];
  return null;
}

// esito: quello di farmaciEsitoConfezione. [] se non serve la ricetta.
function farmaciAdempimenti(esito) {
  const F = _FAR_FONTI;
  const a = (testo, fonte, tipo = 'obbligo') => ({ testo, fonte, tipo });
  const liv = esito && esito.ricetta && esito.ricetta.livello;
  if (!liv || liv === 'no' || liv === 'ignoto') return [];
  const codici = (esito.regimi || []).map(r => r.codice);
  if (liv === 'non-vendibile') {
    return [a('Non dispensare al pubblico in farmacia.', codici.includes('USPL') && !codici.includes('OSP') ? F.art94 : F.art92)];
  }
  const out = [];
  const s = esito.stupefacente;
  const regolarita = _farRegolarita(codici, s);
  if (regolarita) out.push(regolarita);
  if (esito.dichiarazioneInformazioni) out.push(a('Sulla ricetta il medico deve dichiarare di aver fornito al paziente tutte le informazioni sulle dosi, sugli effetti collaterali e sulle modalità tecniche per un uso informato del prodotto; se manca, chiedere al medico di integrarla.', F.caverject));
  // Solo ricetta bianca: sulla ricetta SSN c'e' la fustella (come nel modulo di index.html)
  const prezzo = a('Su ricetta bianca, alla spedizione annotare il prezzo praticato.', F.prezzo, 'buona-pratica');
  const perSezione = s && s.sezione ? _farAdempimentiStupefacente(s, esito.classe) : null;
  if (perSezione) {
    out.push(...perSezione, prezzo);
  } else {
    if (s) out.push(a('Medicinale stupefacente: verificare nella Tabella dei medicinali (DPR 309/90) la sezione, da cui dipendono registro, documento di chi ritira e conservazione.', 'DPR 309/90'));
    if (esito.isotretinoina) {
      // Programma di prevenzione del rischio teratogeno: vale su ricetta SSN e bianca
      out.push(a('Isotretinoina per uso sistemico (ricetta SSN o bianca): la ricetta vale 7 giorni e una sola volta; ritirarla. Se la data di certificazione (test di gravidanza negativo) e quella di prescrizione sono diverse, contattare il medico e contare i 7 giorni dalla meno recente. Le stesse regole di validità valgono per i pazienti maschi.', F.isotretinoina));
      out.push(a('Sulla ricetta devono esserci posologia, data di certificazione e fabbisogno per al massimo 30 giorni di terapia (mg/die).', F.isotretinoina));
      out.push(a('La prima prescrizione la fa il dermatologo con il modulo AIFA; le successive anche il medico di medicina generale.', F.isotretinoina));
      out.push(a('Dispensare una nuova confezione solo con una nuova ricetta; niente richieste per telefono, fax o in via informatica; il paziente riconsegna le capsule non utilizzate a fine terapia.', F.isotretinoina));
      out.push(a('Conservarla 6 mesi, se non va al SSN per il rimborso; poi distruggerla in modo che nessuno possa leggerne i dati.', F.art89));
    } else if (esito.acitretina) {
      // RCP Neotigason par. 4.2 (UFI 23/12/2026): i limiti valgono per le donne in eta' fertile
      out.push(a('Acitretina: per le donne in età fertile la ricetta va spedita entro 7 giorni dalla data di prescrizione e copre al massimo 30 giorni di terapia; per proseguire serve una nuova ricetta. Negli altri casi vale 30 giorni (escluso quello di emissione), una sola erogazione. Ritirare la ricetta.', F.acitretina));
      out.push(a('Il paziente riconsegna le capsule non utilizzate a fine terapia.', F.acitretina));
      out.push(a('Conservarla 6 mesi, se non va al SSN per il rimborso; poi distruggerla in modo che nessuno possa leggerne i dati.', F.art89));
    } else if (codici.includes('RNR') || codici.includes('RNRL') || codici.includes('RMR')) {
      out.push(a('Ritirare la ricetta: vale 30 giorni (escluso quello di emissione) per una sola erogazione.', F.art89));
      out.push(a('Conservarla 6 mesi, se non va al SSN per il rimborso; poi distruggerla in modo che nessuno possa leggerne i dati.', F.art89));
    } else {
      // Classe A: la regola della RR vale per la ricetta bianca; quella SSN e' piu' sotto
      const bianca = esito.classe && esito.classe.codice === 'A' ? 'Su ricetta bianca: ' : '';
      out.push(a(bianca + (bianca ? 'validità' : 'Validità') + ' 6 mesi dalla compilazione, fino a 10 erogazioni (salvo diversa indicazione del medico).', F.art88));
      out.push(a('Se il medico prescrive più di una confezione la ricetta non è ripetibile.', F.art88));
      out.push(a(bianca + (bianca ? 'la' : 'La') + ' ricetta resta al paziente (la legge non ne prevede il ritiro).', F.art88, 'nota'));
    }
    out.push(a('Annotare la data di spedizione e apporre il timbro della farmacia.', F.buonaPratica, 'buona-pratica'));
    out.push(prezzo);
    out.push(a('Ricetta dematerializzata (NRE o NRBE): conservazione e annotazioni sul Sistema TS, tramite il gestionale.', F.dem, 'nota'));
  }
  if (esito.acitretina) {
    out.push(a('Prescrizione su diagnosi e piano terapeutico del dermatologo (durata massima 6 mesi); in base al piano terapeutico prescrive anche il medico curante.', F.acitretina));
  } else if (codici.includes('RRL') || codici.includes('RNRL')) {
    // Regime doppio (es. Xarelto: RR nella FANV, RRL nelle altre indicazioni; UFI
    // 23/12/2026): la limitazione vale solo per alcune indicazioni
    const doppio = codici.includes('RR') || codici.includes('RNR');
    out.push(a(doppio
      ? 'Regime doppio: per alcune indicazioni la ricetta può farla qualsiasi medico; per le altre il prescrittore deve essere lo specialista o il centro indicato (ricetta limitativa). Verificare l\'indicazione e, se è tra quelle limitate, il prescrittore.'
      : 'Verificare che il prescrittore sia lo specialista o il centro indicato sulla confezione.', F.art93));
  }
  if (esito.classe && esito.classe.codice === 'A') {
    out.push(esito.acitretina
      ? a('Su ricetta SSN: per le donne in età fertile valgono gli stessi 7 giorni e i 30 giorni di terapia; la ricetta si trattiene per il rimborso.', F.acitretina, 'ssn')
      : esito.isotretinoina
      ? a('Su ricetta SSN: valgono gli stessi 7 giorni e i 30 giorni di terapia; la ricetta si trattiene per il rimborso.', F.isotretinoina, 'ssn')
      : a('Su ricetta SSN: vale 30 giorni (escluso quello di emissione) per una sola erogazione, salvo la ricetta ripetibile per pazienti cronici indicata dal medico; la ricetta si trattiene per il rimborso.', F.ssnValidita, 'ssn'));
    out.push(a('Su ricetta SSN: il codice fiscale del paziente è obbligatorio.', F.cfSsn, 'ssn'));
    out.push(a('Su ricetta SSN: applicare le fustelle e apporre il timbro della farmacia con la data di spedizione.', F.ssnSpedizione, 'ssn'));
    if (esito.pt) out.push(a('Su ricetta SSN: verificare il piano terapeutico (prescrittore autorizzato e validità).', F.aifaPt, 'ssn'));
    if (esito.dpc) {
      let t = 'Su ricetta SSN: erogare in DPC (distribuzione per conto)';
      if (esito.dpc.esaurimento) t += ', ad esaurimento scorte';
      if (esito.dpc.contingentato) t += '; contingentato: al massimo una confezione per ricetta';
      out.push(a(t + '.', F.dpc, 'ssn'));
    }
  }
  return out;
}

// ── Export per browser + Node ────────────────────────────────────────────
const _exportsFarmaci = {
  farmaciOrdinaPerDosaggio, farmaciUnisciProdotti, farmaciPertinenti, farmaciSoloAic, farmaciPertinentiFoto, farmaciAdempimenti,
  AIFA_API_RICERCA, AIFA_SITO, REGIMI_FORNITURA, SEZIONI_STUPEFACENTI, FARMACI_PROMPT_FOTO,
  farmaciTestoRicerca, farmaciUrlRicerca, farmaciSezioneStupefacenti, farmaciClasse,
  prodottiDaRispostaAifa, farmaciRicetta, farmaciEsitoConfezione, farmaciTestoDpc,
  farmaciRaggruppa, farmaciCercaAifa, farmaciDaFoto, farmaciRicercaDaFoto,
};
Object.assign(globalThis, _exportsFarmaci);
if (typeof module !== 'undefined' && module.exports) module.exports = _exportsFarmaci;
