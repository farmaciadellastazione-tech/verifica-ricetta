import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';
import { FILE_CON_BUILD, currentAppBuild } from '../tools/bump-build.mjs';

// "Che ricetta serve?" (farmaci.html, 21/12/2026): dal nome o AIC al regime di
// dispensazione AIFA, classe, sezione stupefacenti e DPC Liguria. Le fixture in
// tests/fixtures/aifa/ sono risposte reali della Banca Dati Farmaci AIFA
// (api.aifa.gov.it, 21/12/2026).
const {
  farmaciTestoRicerca, farmaciUrlRicerca, farmaciSezioneStupefacenti, farmaciClasse,
  prodottiDaRispostaAifa, farmaciRicetta, farmaciEsitoConfezione, farmaciTestoDpc,
  farmaciRaggruppa, farmaciCercaAifa, farmaciDaFoto, farmaciRicercaDaFoto,
  farmaciOrdinaPerDosaggio, farmaciPertinenti, farmaciSoloAic, farmaciPertinentiFoto, FARMACI_PROMPT_FOTO, farmaciUnisciProdotti,
  farmaciAdempimenti,
  cercaDpc, contingentato, elencoDpc,
} = globalThis;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leggi = f => readFileSync(resolve(ROOT, f), 'utf8');
const fixture = nome => JSON.parse(leggi(`tests/fixtures/aifa/${nome}.json`));
const prodotti = nome => prodottiDaRispostaAifa(fixture(nome)).prodotti;
const DPC = { cerca: r => cercaDpc(r), contingentato: r => contingentato(r) };
// Primo gruppo di confezioni in commercio del prodotto con quella forma.
const esito = (nome, forma) => {
  const p = prodotti(nome).find(x => x.forma.toLowerCase().includes(forma.toLowerCase()));
  if (!p) throw new Error(`${nome}: forma ${forma} non trovata`);
  return farmaciRaggruppa(p, DPC).gruppi;
};

describe('testo da cercare', () => {
  it('un AIC di 9 cifre vince sul resto del testo', () => {
    expect(farmaciTestoRicerca('AIC n. 012745143')).toBe('012745143');
    expect(farmaciTestoRicerca('A012745143')).toBe('012745143');
    expect(farmaciTestoRicerca('  Xarelto   20 mg ')).toBe('Xarelto 20 mg');
    expect(farmaciTestoRicerca(null)).toBe('');
  });

  it('URL della ricerca AIFA con il testo codificato', () => {
    expect(farmaciUrlRicerca('ms contin', 2)).toBe(
      'https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/formadosaggio/ricerca?query=ms%20contin&spellingCorrection=true&page=2');
  });
});

describe('risposta AIFA -> prodotti', () => {
  it('legge nome, forma, principi, confezioni con regime e classe', () => {
    const r = prodottiDaRispostaAifa(fixture('tachipirina'));
    expect(r.totale).toBe(21);
    expect(r.pagine).toBe(3);
    const p = r.prodotti[0];
    expect(p.nome).toBe('TACHIPIRINA');
    expect(p.principi).toEqual(['PARACETAMOLO']);
    expect(p.confezioni[0]).toMatchObject({ aic: '012745143', regimi: ['RR'], classe: 'C', inCommercio: true });
    expect(p.confezioni[0].descrizione).not.toMatch(/"/);
  });

  it('prima i prodotti con almeno una confezione in commercio', () => {
    const pp = prodotti('tachipirina');
    const primoFuori = pp.findIndex(p => !p.confezioni.some(c => c.inCommercio));
    expect(primoFuori).toBeGreaterThan(0);
    expect(pp.slice(primoFuori).every(p => !p.confezioni.some(c => c.inCommercio))).toBe(true);
  });

  it('formato inatteso: errore chiaro, non un elenco vuoto', () => {
    expect(() => prodottiDaRispostaAifa({ status: 200, data: null })).toThrow(/formato inatteso/);
    expect(() => prodottiDaRispostaAifa({ data: { items: [] } })).toThrow(/formato inatteso/);
  });
});

describe('serve la ricetta?', () => {
  it('Tachipirina: 1000 mg con ricetta ripetibile, supposte neonati senza ricetta', () => {
    const cpr = esito('tachipirina', '1000 mg COMPRESSA');
    expect(cpr[0].esito.ricetta).toMatchObject({ livello: 'si' });
    expect(cpr[0].esito.regimi.map(r => r.codice)).toEqual(['RR']);
    expect(cpr[0].esito.classe.codice).toBe('C');
    expect(esito('tachipirina', '62.5 mg SUPPOSTA')[0].esito.ricetta).toMatchObject({ livello: 'no', titolo: 'Senza ricetta' });
  });

  it('regimi: SOP/OTC senza ricetta, RMR ricalco, OSP/USPL non vendibili', () => {
    expect(farmaciRicetta(['OTC']).livello).toBe('no');
    expect(farmaciRicetta(['SOP']).livello).toBe('no');
    expect(farmaciRicetta(['RR', 'RRL']).livello).toBe('si');
    expect(farmaciRicetta(['RMR']).livello).toBe('ricalco');
    expect(farmaciRicetta(['OSP']).livello).toBe('non-vendibile');
    expect(farmaciRicetta(['USPL']).livello).toBe('non-vendibile');
    expect(farmaciRicetta(['RNRL', 'OSP']).livello).toBe('si');
    expect(farmaciRicetta([]).livello).toBe('ignoto');
    expect(farmaciRicetta(['XYZ']).livello).toBe('ignoto');
  });

  it('RR: 6 mesi e 10 erogazioni; RNR: 30 giorni (come nel prompt)', () => {
    const [g] = esito('tachipirina', '1000 mg COMPRESSA');
    expect(g.esito.regimi[0].spiegazione).toMatch(/6 mesi.*10 erogazioni/);
    const [m] = esito('ms-contin', '30 mg');
    expect(m.esito.regimi[0].spiegazione).toMatch(/30 giorni/);
  });
});

describe('classe di rimborsabilita\'', () => {
  it('A con piano terapeutico, H, C, Cnn', () => {
    expect(farmaciClasse('A', true).testo).toMatch(/SSN.*piano terapeutico/);
    expect(farmaciClasse('A', false).testo).not.toMatch(/piano terapeutico/);
    expect(farmaciClasse('H').testo).toMatch(/ospedale/);
    expect(farmaciClasse('C').ssn).toBe(false);
    expect(farmaciClasse('Cnn').codice).toBe('C(nn)');
    expect(farmaciClasse('').testo).toMatch(/non indicata/);
  });

  it('Xarelto 20 mg: stessa forma, confezioni in classe A (con PT) e in classe C', () => {
    const g = esito('xarelto', '20 mg');
    expect(g.map(x => x.esito.classe.codice).sort()).toEqual(['A', 'C']);
    const a = g.find(x => x.esito.classe.codice === 'A');
    expect(a.esito.pt).toBe(true);
    expect(a.esito.regimi.map(r => r.codice)).toEqual(['RR', 'RRL']);
  });
});

describe('sezione stupefacenti (Tabella dei medicinali, DPR 309/90)', () => {
  it('Ritalin (metilfenidato, RMR): sez. A, ricalco', () => {
    const [g] = esito('ritalin', '10 mg COMPRESSA');
    expect(g.esito.ricetta.livello).toBe('ricalco');
    expect(g.esito.stupefacente).toMatchObject({ sezione: 'A', documento: true });
  });

  it('MS Contin (morfina orale, RNR): sez. D senza documento del ritirante', () => {
    const [g] = esito('ms-contin', '30 mg');
    expect(g.esito.stupefacente).toMatchObject({ sezione: 'D', documento: false });
    expect(g.esito.stupefacente.testo).toMatch(/6 mesi/);
  });

  it('Xanax (alprazolam, RR): sez. E, max 3 erogazioni', () => {
    const [g] = esito('xanax', '0.5 mg');
    expect(g.esito.stupefacente.sezione).toBe('E');
    expect(g.esito.stupefacente.testo).toMatch(/3 erogazioni/);
  });

  it('Gardenale (fenobarbital): sez. C con registro', () => {
    const [g] = esito('gardenale', '50 mg');
    expect(g.esito.stupefacente.sezione).toBe('C');
    expect(g.esito.stupefacente.testo).toMatch(/registro/);
  });

  it('Alcover (sodio oxibato) e Sativex (THC): sez. B', () => {
    expect(esito('alcover', 'soluzione')[0].esito.stupefacente.sezione).toBe('B');
    expect(esito('sativex', 'spray')[0].esito.stupefacente.sezione).toBe('B');
  });

  it('Epidyolex (cannabidiolo purificato) non e\' stupefacente', () => {
    expect(esito('epidyolex', 'soluzione')[0].esito.stupefacente).toBeNull();
  });

  it('tramadolo e tapentadolo in sez. D: documento del ritirante (dopo il 15/06/2009)', () => {
    expect(farmaciSezioneStupefacenti(['TRAMADOLO CLORIDRATO'], ['RNR'])).toMatchObject({ sezione: 'D', documento: true });
    expect(farmaciSezioneStupefacenti(['TAPENTADOLO'], ['RNR']).testo).toMatch(/6-bis/);
  });

  it('non stupefacenti: pregabalin, gabapentin, paracetamolo', () => {
    expect(farmaciSezioneStupefacenti(['PREGABALIN'], ['RNR'])).toBeNull();
    expect(farmaciSezioneStupefacenti(['GABAPENTIN'], ['RR'])).toBeNull();
    expect(farmaciSezioneStupefacenti(['PARACETAMOLO'], ['RR'])).toBeNull();
  });

  it('regime che non permette di dedurre la sezione: da verificare, senza inventarla', () => {
    const s = farmaciSezioneStupefacenti(['KETAMINA CLORIDRATO'], ['OSP']);
    expect(s.sezione).toBeNull();
    expect(s.testo).toMatch(/verificare/);
  });
});

describe('DPC Liguria (elenco regionale di dpc-core.js)', () => {
  it('Xarelto 20 mg classe A: confezione nell\'elenco DPC', () => {
    const a = esito('xarelto', '20 mg').find(x => x.esito.classe.codice === 'A');
    expect(a.esito.dpc).toMatchObject({ confezione: true, esaurimento: false });
    expect(farmaciTestoDpc(a.esito.dpc, 'Liguria')).toMatch(/In DPC Liguria/);
  });

  it('Xarelto in classe C: niente DPC (riguarda solo la classe A)', () => {
    const c = esito('xarelto', '20 mg').find(x => x.esito.classe.codice === 'C');
    expect(c.esito.dpc).toBeNull();
  });

  it('principio attivo in DPC ma confezione non in elenco: lo dice', () => {
    const t = farmaciTestoDpc({ confezione: false, esaurimento: true, contingentato: 'Campral 333 mg 84 cpr' }, 'Liguria');
    expect(t).toMatch(/Principio attivo in DPC Liguria/);
    expect(t).toMatch(/esaurimento/);
    expect(t).toMatch(/Contingentato/);
  });

  it('senza elenco DPC nessun esito DPC', () => {
    const p = prodotti('xarelto')[0];
    expect(farmaciEsitoConfezione(p.confezioni[0], p, null).dpc).toBeNull();
  });

  it('l\'elenco usato e\' quello della regione della farmacia', () => {
    expect(elencoDpc().regione).toBe('Liguria');
  });
});

describe('raggruppamento delle confezioni', () => {
  it('confezioni con lo stesso esito in un solo gruppo; non in commercio a parte', () => {
    const p = prodotti('xarelto').find(x => x.forma.includes('20 mg'));
    const r = farmaciRaggruppa(p, DPC);
    const totale = r.gruppi.reduce((n, g) => n + g.confezioni.length, 0) + r.nonInCommercio.length;
    expect(totale).toBe(p.confezioni.length);
    expect(r.gruppi.every(g => g.confezioni.every(c => c.inCommercio))).toBe(true);
  });

  it('nessuna confezione in commercio: le mostra comunque, segnalandolo', () => {
    const p = { nome: 'X', forma: 'f', principi: ['PARACETAMOLO'], confezioni: [
      { aic: '000000001', descrizione: 'a', regimi: ['SOP'], classe: 'C', pt: false, inCommercio: false }] };
    const r = farmaciRaggruppa(p, DPC);
    expect(r.soloNonInCommercio).toBe(true);
    expect(r.gruppi[0].confezioni).toHaveLength(1);
  });
});

describe('ricerca online (fetch iniettato)', () => {
  const risposta = (status, body) => async () => ({ ok: status === 200, status, json: async () => body });

  it('cerca e restituisce i prodotti, con l\'URL dell\'AIC', async () => {
    let url = '';
    const f = async u => { url = u; return { ok: true, status: 200, json: async () => fixture('ritalin') }; };
    const r = await farmaciCercaAifa('AIC 035040017', { fetch: f });
    expect(url).toContain('query=035040017');
    expect(r.testo).toBe('035040017');
    expect(r.prodotti[0].nome).toBe('RITALIN');
  });

  it('testo vuoto: nessuna chiamata', async () => {
    let chiamate = 0;
    const r = await farmaciCercaAifa('  ', { fetch: async () => { chiamate++; } });
    expect(chiamate).toBe(0);
    expect(r.prodotti).toEqual([]);
  });

  it('errori: rete, HTTP, JSON non valido -> messaggi in italiano', async () => {
    await expect(farmaciCercaAifa('xanax', { fetch: async () => { throw new TypeError('Failed to fetch'); } }))
      .rejects.toThrow(/non raggiungibile/);
    await expect(farmaciCercaAifa('xanax', { fetch: risposta(500, {}) })).rejects.toThrow(/HTTP 500/);
    await expect(farmaciCercaAifa('xanax', { fetch: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } }) }))
      .rejects.toThrow(/non leggibile/);
  });
});

// Segnalazione dal banco del 21/12/2026: "voltaren gel" dava 36 risultati. L'AIFA
// cerca solo per nome (ignora "gel"): supposte, compresse e colliri prima del gel,
// che arrivava solo dalla seconda pagina; e ogni importatore parallelo e' un
// risultato a se' (Voltaren 100 mg supposta 7 volte).
describe('ricerca con piu\' parole: "voltaren gel"', () => {
  const pagineVg = [0, 1, 2, 3].map(p => fixture(`voltaren-gel-p${p}`));
  const fetchVg = chieste => async u => {
    const p = Number(new URL(u).searchParams.get('page'));
    chieste.push(p);
    return { ok: true, status: 200, json: async () => pagineVg[p] };
  };
  const chiave = p => `${p.nome}|${p.forma.toLowerCase()}`;

  it('scarica tutte le pagine e unisce i doppioni (stesso nome e forma)', async () => {
    const chieste = [];
    const r = await farmaciCercaAifa('voltaren gel', { fetch: fetchVg(chieste) });
    expect(chieste.sort()).toEqual([0, 1, 2, 3]);
    expect(r.totale).toBe(36);
    const chiavi = r.prodotti.map(chiave);
    expect(new Set(chiavi).size).toBe(chiavi.length);
    const supposta = r.prodotti.filter(p => p.nome === 'VOLTAREN' && /100 mg supposta/i.test(p.forma));
    expect(supposta).toHaveLength(1);
    const confSupposte = pagineVg.flatMap(j => j.data.content)
      .filter(c => c.medicinale.denominazioneMedicinale === 'VOLTAREN' && /100 mg SUPPOSTA/i.test(c.descrizioneFormaDosaggio))
      .flatMap(c => c.confezioni.map(x => x.aic));
    expect(supposta[0].confezioni.map(c => c.aic).sort()).toEqual([...new Set(confSupposte)].sort());
  });

  it('prima le forme con tutte le parole cercate (il gel), le altre a parte', async () => {
    const r = await farmaciCercaAifa('voltaren gel', { fetch: fetchVg([]) });
    const { pertinenti, altri } = farmaciPertinenti(r.prodotti, r.testo);
    expect(pertinenti.length).toBeGreaterThan(0);
    expect(pertinenti.every(p => /gel/i.test(`${p.nome} ${p.forma}`))).toBe(true);
    expect(pertinenti.map(p => p.forma)).toEqual(expect.arrayContaining(['1 % GEL', '2 % GEL']));
    expect(altri.some(p => /supposta/i.test(p.forma))).toBe(true);
    expect(pertinenti.length + altri.length).toBe(r.prodotti.length);
    // Voltaren Emulgel e' da banco
    expect(farmaciRaggruppa(pertinenti[0], DPC).gruppi[0].esito.ricetta.livello).toBe('no');
  });

  it('parole che non filtrano nulla, solo il nome o un AIC: tutto pertinente', () => {
    const pp = prodotti('xarelto');
    expect(farmaciPertinenti(pp, 'xarelto')).toEqual({ pertinenti: pp, altri: [] });
    expect(farmaciPertinenti(pp, 'xarelto sciroppo')).toEqual({ pertinenti: pp, altri: [] });
    expect(farmaciPertinenti(pp, '038744189')).toEqual({ pertinenti: pp, altri: [] });
  });

  it('dosaggio tra le parole: "xarelto 15" porta in cima il 15 mg', () => {
    const { pertinenti } = farmaciPertinenti(prodotti('xarelto'), 'xarelto 15');
    expect(pertinenti.every(p => /15/.test(p.forma))).toBe(true);
  });

  it('al massimo maxPagine pagine: lo dice (troncato)', async () => {
    const chieste = [];
    const r = await farmaciCercaAifa('voltaren gel', { fetch: fetchVg(chieste), maxPagine: 2 });
    expect(chieste.sort()).toEqual([0, 1]);
    expect(r.troncato).toBe(true);
  });
});

// Richiesta dal banco del 21/12/2026: passando il codice (AIC, anche letto dal
// lettore di codici a barre come "A038744189") deve uscire la confezione precisa,
// non tutte le confezioni della forma (Xarelto 20 mg: 9, in classe A e C).
describe('ricerca per AIC: solo quella confezione', () => {
  const fetchXarelto = async () => ({ ok: true, status: 200, json: async () => fixture('xarelto') });

  it('AIC di Xarelto 20 mg 28 cpr (classe A): una sola confezione, in DPC', async () => {
    const r = await farmaciCercaAifa('038744189', { fetch: fetchXarelto });
    expect(r.aic).toBe('038744189');
    expect(r.prodotti).toHaveLength(1);
    expect(r.prodotti[0].confezioni.map(c => c.aic)).toEqual(['038744189']);
    const { gruppi, nonInCommercio } = farmaciRaggruppa(r.prodotti[0], DPC);
    expect(gruppi).toHaveLength(1);
    expect(nonInCommercio).toEqual([]);
    expect(gruppi[0].esito.classe.codice).toBe('A');
    expect(gruppi[0].esito.dpc).toMatchObject({ confezione: true });
  });

  it('codice a barre "A038744191" (98 cpr, classe C): solo quella, senza DPC', async () => {
    const r = await farmaciCercaAifa('A038744191', { fetch: fetchXarelto });
    expect(r.prodotti.flatMap(p => p.confezioni.map(c => c.aic))).toEqual(['038744191']);
    expect(farmaciRaggruppa(r.prodotti[0], DPC).gruppi[0].esito).toMatchObject({ dpc: null, classe: { codice: 'C' } });
  });

  it('ricerca per nome: nessun filtro sulle confezioni', async () => {
    const r = await farmaciCercaAifa('xarelto', { fetch: fetchXarelto });
    expect(r.aic).toBe('');
    expect(r.prodotti.find(p => p.forma.startsWith('20 mg')).confezioni.length).toBeGreaterThan(1);
  });

  it('AIC non tra le confezioni restituite: nessun risultato inventato', () => {
    expect(farmaciSoloAic(prodotti('xarelto'), '999999999')).toEqual([]);
  });
});

describe('foto della confezione', () => {
  it('legge la risposta di Gemini e cerca per AIC, poi nome, poi principio', () => {
    const l = farmaciDaFoto('```json\n{"nome":"Xarelto","dosaggio":"20 mg","aic":"038 744 189","principio_attivo":"rivaroxaban"}\n```');
    expect(l).toEqual({ nome: 'Xarelto', dosaggio: '20 mg', aic: '038744189', principio_attivo: 'rivaroxaban' });
    expect(farmaciRicercaDaFoto(l)).toBe('038744189');
    expect(farmaciRicercaDaFoto({ ...l, aic: '' })).toBe('Xarelto');
    expect(farmaciRicercaDaFoto({ nome: '', aic: '', principio_attivo: 'rivaroxaban' })).toBe('rivaroxaban');
  });

  it('AIC incompleto scartato; risposta vuota o non JSON -> null', () => {
    expect(farmaciDaFoto('{"nome":"Xanax","aic":"1234"}').aic).toBe('');
    expect(farmaciDaFoto('{"nome":"","aic":"","principio_attivo":""}')).toBeNull();
    expect(farmaciDaFoto('non so')).toBeNull();
  });

  it('il dosaggio letto porta in cima i prodotti con quel dosaggio', () => {
    const pp = prodotti('xarelto');
    const ord = farmaciOrdinaPerDosaggio(pp, '15 mg');
    expect(ord[0].forma).toMatch(/^15 mg/);
    expect(ord).toHaveLength(pp.length);
    expect(farmaciOrdinaPerDosaggio(pp, '')).toBe(pp);
    expect(farmaciOrdinaPerDosaggio(prodotti('xanax'), '0,5 mg')[0].forma).toMatch(/^0\.5 mg/);
  });
});

// Richiesta del 21/12/2026: dalla foto leggere anche la forma farmaceutica, cosi'
// l'Aulin in bustine non si confonde con il gel (regimi diversi: granulato RNR,
// gel SOP). L'AIFA scrive "GRANULATO" nella forma e "BUSTINE" solo nella confezione.
describe('foto: forma farmaceutica letta (Aulin bustine, non gel)', () => {
  const aulin = () => prodotti('aulin');
  const forme = r => r.pertinenti.map(p => p.formaFarmaceutica);

  it('Gemini restituisce anche forma e confezione', () => {
    const l = farmaciDaFoto('{"nome":"Aulin","dosaggio":"100 mg","aic":"","principio_attivo":"nimesulide","forma":" granulato per sospensione orale ","confezione":"30 bustine"}');
    expect(l).toMatchObject({ nome: 'Aulin', forma: 'granulato per sospensione orale', confezione: '30 bustine' });
    expect(FARMACI_PROMPT_FOTO).toMatch(/"forma"/);
    expect(FARMACI_PROMPT_FOTO).toMatch(/"confezione"/);
  });

  it('granulato per sospensione orale, 30 bustine -> solo il granulato in cima', () => {
    const r = farmaciPertinentiFoto(aulin(), { nome: 'Aulin', dosaggio: '100 mg', forma: 'granulato per sospensione orale', confezione: '30 bustine' });
    expect(forme(r)).toEqual(['Granulato']);
    expect(r.altri.map(p => p.formaFarmaceutica).sort()).toEqual(['Compressa', 'Gel']);
  });

  it('solo "bustine" (scritto sulla confezione): granulato', () => {
    expect(forme(farmaciPertinentiFoto(aulin(), { nome: 'Aulin', forma: 'bustine' }))).toEqual(['Granulato']);
  });

  it('gel -> gel (senza ricetta); compresse -> compressa', () => {
    const gel = farmaciPertinentiFoto(aulin(), { nome: 'Aulin', forma: 'gel', confezione: 'tubo da 50 g' });
    expect(forme(gel)).toEqual(['Gel']);
    expect(farmaciRaggruppa(gel.pertinenti[0], DPC).gruppi[0].esito.ricetta.livello).toBe('no');
    expect(forme(farmaciPertinentiFoto(aulin(), { nome: 'Aulin', forma: 'compresse' }))).toEqual(['Compressa']);
  });

  // Prova al banco del 21/12/2026 (foto vera): "TACHIPIRINA 500 mg compresse"
  // mostrava 6 forme (anche 1000 mg, orodispersibile, ...): il dosaggio letto
  // solo riordinava. Ora restringe, e a parita' di forma vince quella esatta.
  const tachipirina = () => farmaciUnisciProdotti([0, 1, 2].flatMap(p => prodotti(`tachipirina-tutte-p${p}`)));
  const formeDosi = r => r.pertinenti.map(p => `${p.forma}`);

  it('Tachipirina 500 mg compresse: solo il 500 mg compressa', () => {
    const r = farmaciPertinentiFoto(tachipirina(), { nome: 'TACHIPIRINA', dosaggio: '500 mg', forma: 'compresse' });
    expect(formeDosi(r)).toEqual(['500 mg COMPRESSA']);
    expect(r.altri.length).toBe(tachipirina().length - 1);
  });

  it('Tachipirina Flashtab 500 mg compresse orodispersibili: la Flashtab', () => {
    const r = farmaciPertinentiFoto(tachipirina(), { nome: 'TACHIPIRINA FLASHTAB', dosaggio: '500 mg', forma: 'compresse orodispersibili' });
    expect(r.pertinenti.map(p => `${p.nome} ${p.forma}`)).toEqual(['TACHIPIRINA FLASHTAB 500 mg COMPRESSA ORODISPERSIBILE']);
  });

  it('solo il dosaggio letto (1000 mg): solo le forme da 1000 mg', () => {
    const r = farmaciPertinentiFoto(tachipirina(), { nome: 'TACHIPIRINA', dosaggio: '1000 mg' });
    expect(r.pertinenti.length).toBeGreaterThan(1);
    expect(r.pertinenti.every(p => /^1000 mg/.test(p.forma))).toBe(true);
  });

  it('dosaggio che non esiste (letto male): non nasconde nulla per il dosaggio', () => {
    const r = farmaciPertinentiFoto(tachipirina(), { nome: 'TACHIPIRINA', dosaggio: '750 mg', forma: 'supposte' });
    expect(r.pertinenti.length).toBeGreaterThan(1);
    expect(r.pertinenti.every(p => /supposta/i.test(p.forma))).toBe(true);
  });

  it('Aulin 100 mg con la forma: resta una forma sola', () => {
    const r = farmaciPertinentiFoto(aulin(), { nome: 'Aulin', dosaggio: '100 mg', forma: 'compresse' });
    expect(forme(r)).toEqual(['Compressa']);
  });

  it('forma non letta o che non corrisponde a nulla: tutte le forme', () => {
    const pp = aulin();
    expect(farmaciPertinentiFoto(pp, { nome: 'Aulin' })).toEqual({ pertinenti: pp, altri: [] });
    expect(farmaciPertinentiFoto(pp, { nome: 'Aulin', forma: 'sciroppo' })).toEqual({ pertinenti: pp, altri: [] });
    expect(farmaciPertinentiFoto(pp, null)).toEqual({ pertinenti: pp, altri: [] });
  });
});

// Richiesta del 21/12/2026: rendere evidenti gli adempimenti del farmacista
// (documento, conservazione, timbro, registro...). Fonti verificate: art. 88-94
// D.Lgs. 219/2006 (Normattiva), art. 45 DPR 309/90 e riepilogo Federfarma
// stupefacenti (Drive). Data e timbro su RR/RNR comuni: buona pratica (scelta
// dell'utente), non obbligo di legge.
describe('adempimenti del farmacista', () => {
  const adempimenti = (nome, forma, classe) => {
    const g = esito(nome, forma);
    const x = classe ? g.find(y => y.esito.classe.codice === classe) : g[0];
    return farmaciAdempimenti(x.esito);
  };
  const testi = aa => aa.map(a => a.testo).join(' | ');
  const tipo = (aa, re) => (aa.find(a => re.test(a.testo)) || {}).tipo;

  it('ogni adempimento ha testo, fonte e tipo', () => {
    for (const aa of [adempimenti('ritalin', '10 mg COMPRESSA'), adempimenti('aulin', '100 mg GRANULATO'), adempimenti('xarelto', '20 mg', 'A')]) {
      expect(aa.length).toBeGreaterThan(0);
      for (const a of aa) {
        expect(a.testo).toBeTruthy();
        expect(a.fonte).toBeTruthy();
        expect(['obbligo', 'buona-pratica', 'ssn', 'nota']).toContain(a.tipo);
      }
    }
  });

  it('senza ricetta (SOP/OTC): nessun adempimento di ricetta', () => {
    expect(adempimenti('tachipirina', '62.5 mg SUPPOSTA')).toEqual([]);
  });

  it('RR comune (Tachipirina 1000): validita\' e ripetibilita\', la ricetta resta al paziente; data e timbro come buona pratica', () => {
    const aa = adempimenti('tachipirina', '1000 mg COMPRESSA');
    expect(testi(aa)).toMatch(/6 mesi.*10/);
    expect(testi(aa)).toMatch(/più di una confezione/);
    expect(testi(aa)).toMatch(/resta al paziente/);
    expect(testi(aa)).not.toMatch(/[Rr]itirare/);
    expect(tipo(aa, /timbro/)).toBe('buona-pratica');
    expect(aa.find(a => /6 mesi/.test(a.testo)).fonte).toMatch(/art\. 88/);
  });

  it('RNR comune (Aulin granulato): ritirare, conservare 6 mesi, distruggere; niente registro ne\' documento', () => {
    const aa = adempimenti('aulin', '100 mg GRANULATO');
    expect(tipo(aa, /[Rr]itirare la ricetta/)).toBe('obbligo');
    expect(testi(aa)).toMatch(/6 mesi/);
    expect(testi(aa)).toMatch(/distrugg/);
    expect(aa.find(a => /6 mesi/.test(a.testo)).fonte).toMatch(/art\. 89/);
    expect(testi(aa)).not.toMatch(/registro|documento/i);
    expect(tipo(aa, /timbro/)).toBe('buona-pratica');
  });

  it('sez. A (Ritalin, ricalco): documento, data e timbro, registro, 2 anni, copia all\'assistito', () => {
    const aa = adempimenti('ritalin', '10 mg COMPRESSA');
    const t = testi(aa);
    expect(t).toMatch(/documento/);
    expect(tipo(aa, /timbro della farmacia/)).toBe('obbligo');
    expect(t).toMatch(/registro/);
    expect(t).toMatch(/2 anni/);
    expect(t).toMatch(/copia assistito/);
    expect(t).not.toMatch(/Sistema TS/); // sez. A solo a ricalco
    expect(aa.find(a => /documento/.test(a.testo)).fonte).toMatch(/DPR 309\/90|DM 10\/03\/2006/);
  });

  it('sez. C (Gardenale): ritirare, registro, 2 anni, niente documento', () => {
    const t = testi(adempimenti('gardenale', '50 mg'));
    expect(t).toMatch(/[Rr]itirare/);
    expect(t).toMatch(/registro/);
    expect(t).toMatch(/2 anni/);
    expect(t).toMatch(/[Nn]iente documento/);
  });

  it('sez. D prima del 2009 (MS Contin): ritirare, 6 mesi, niente registro ne\' documento; dematerializzata sul Sistema TS', () => {
    const aa = adempimenti('ms-contin', '30 mg');
    const t = testi(aa);
    expect(t).toMatch(/[Rr]itirare/);
    expect(t).toMatch(/6 mesi/);
    expect(t).toMatch(/[Nn]iente registro/);
    expect(t).toMatch(/[Nn]iente documento/);
    expect(tipo(aa, /timbro della farmacia/)).toBe('obbligo');
    expect(tipo(aa, /Sistema TS/)).toBe('nota');
  });

  it('sez. D dopo il 2009 (tramadolo): documento e 2 anni', () => {
    const e = { ricetta: farmaciRicetta(['RNR']), regimi: [{ codice: 'RNR' }], classe: farmaciClasse('A'), pt: false,
      stupefacente: farmaciSezioneStupefacenti(['TRAMADOLO CLORIDRATO'], ['RNR']), dpc: null };
    const t = testi(farmaciAdempimenti(e));
    expect(t).toMatch(/documento/);
    expect(t).toMatch(/2 anni/);
    expect(t).not.toMatch(/6 mesi/);
  });

  it('sez. E (Xanax): data e timbro, fino a 3 volte in 30 giorni, niente documento, non si ritira', () => {
    const t = testi(adempimenti('xanax', '0.5 mg'));
    expect(t).toMatch(/3 volte/);
    expect(t).toMatch(/30 giorni/);
    expect(t).toMatch(/[Nn]iente documento/);
    expect(t).not.toMatch(/[Rr]itirare/);
  });

  it('consegna ridotta o frazionata degli stupefacenti: annotare e avvisare il medico', () => {
    expect(testi(adempimenti('ms-contin', '30 mg'))).toMatch(/frazionat.*medico/);
  });

  it('Xarelto 20 mg classe A: su ricetta SSN verificare il piano terapeutico ed erogare in DPC', () => {
    const aa = adempimenti('xarelto', '20 mg', 'A');
    expect(tipo(aa, /piano terapeutico/)).toBe('ssn');
    expect(tipo(aa, /DPC/)).toBe('ssn');
  });

  it('limitative (RRL/RNRL): verificare il prescrittore', () => {
    expect(testi(adempimenti('eliquis', '5 mg'))).toMatch(/prescrittore/);
  });

  it('OSP/USPL: non dispensare', () => {
    const e = { ricetta: farmaciRicetta(['OSP']), regimi: [{ codice: 'OSP' }], classe: farmaciClasse('H'), pt: false, stupefacente: null, dpc: null };
    const aa = farmaciAdempimenti(e);
    expect(aa).toHaveLength(1);
    expect(aa[0].testo).toMatch(/[Nn]on dispensare/);
  });

  it('stupefacente con sezione non deducibile: rimanda alla Tabella dei medicinali', () => {
    const e = { ricetta: farmaciRicetta(['RNRL']), regimi: [{ codice: 'RNRL' }], classe: farmaciClasse('A'), pt: false,
      stupefacente: { sezione: null, documento: null, testo: '' }, dpc: null };
    expect(testi(farmaciAdempimenti(e))).toMatch(/Tabella dei medicinali/);
  });
});

// Segnalazione del 21/12/2026 ("xarelto non mi risulta dpc"): nell'Elenco A
// Liguria le confezioni Xarelto sono "ad esaurimento scorte" (in uscita dalla
// DPC); il rivaroxaban resta in DPC con i generici. La pagina diceva solo
// "erogare in DPC".
describe('DPC: confezione ad esaurimento scorte (Xarelto)', () => {
  const xa = () => esito('xarelto', '20 mg').find(x => x.esito.classe.codice === 'A');

  it('l\'esito segna la confezione come ad esaurimento e indica i generici in distribuzione', () => {
    const d = xa().esito.dpc;
    expect(d.confezioneEsaurimento).toBe(true);
    expect(d.inDistribuzione.join(' ')).toMatch(/RIVAROXABAN (EG|VIATRIS)/);
  });

  it('il testo DPC dice che la confezione è in uscita dalla DPC, non "si eroga in DPC"', () => {
    const t = farmaciTestoDpc(xa().esito.dpc, 'Liguria');
    expect(t).toMatch(/in uscita dalla DPC/);
    expect(t).toMatch(/esaurimento scorte/);
    expect(t).toMatch(/GopenDPC/);
    expect(t).toMatch(/rivaroxaban/i);
    expect(t).not.toMatch(/Su ricetta SSN si eroga in distribuzione per conto/);
  });

  it('l\'adempimento SSN non dice "erogare in DPC" ma "in uscita dalla DPC"', () => {
    const aa = farmaciAdempimenti(xa().esito);
    const dpc = aa.find(a => /DPC/.test(a.testo));
    expect(dpc.testo).toMatch(/in uscita dalla DPC/);
    expect(dpc.testo).not.toMatch(/^Su ricetta SSN: erogare in DPC/);
  });

  it('una confezione in distribuzione resta "erogare in DPC" (Rivaroxaban Viatris 20 mg, AIC 049793476)', () => {
    const e = { ricetta: farmaciRicetta(['RR']), regimi: [{ codice: 'RR' }], classe: farmaciClasse('A'), pt: false, stupefacente: null,
      dpc: { confezione: true, esaurimento: false, confezioneEsaurimento: false, inDistribuzione: [], contingentato: '' } };
    expect(farmaciAdempimenti(e).find(a => /DPC/.test(a.testo)).testo).toMatch(/^Su ricetta SSN: erogare in DPC/);
  });
});

describe('farmaci.html nell\'app', () => {
  const html = leggi('farmaci.html');
  const scripts = [...html.matchAll(/<script src="([^"]+\.js)"><\/script>/g)].map(m => m[1]);

  it('carica dpc-core.js, dpc-liguria.js e farmaci-core.js, in quest\'ordine', () => {
    expect(scripts).toEqual(['dpc-core.js', 'dpc-liguria.js', 'farmaci-core.js']);
  });

  it('gli script si caricano insieme come nel browser, senza funzioni doppie', () => {
    const ctx = vm.createContext({ console });
    ctx.globalThis = ctx;
    const dove = new Map();
    const doppie = [];
    for (const s of scripts) {
      const src = leggi(s);
      vm.runInContext(src, ctx, { filename: s });
      for (const m of src.matchAll(/^(?:async\s+)?function\s+([\w$]+)/gm)) {
        if (dove.has(m[1]) && dove.get(m[1]) !== s) doppie.push(`${m[1]}: ${dove.get(m[1])} e ${s}`);
        dove.set(m[1], s);
      }
    }
    expect(doppie).toEqual([]);
    expect(typeof ctx.farmaciCercaAifa).toBe('function');
    expect(ctx.elencoDpc().regione).toBe('Liguria');
  });

  it('l\'input foto resta nel layout (iOS PWA: niente display:none)', () => {
    expect(html).toContain('class="foto-input"');
    expect(html).toMatch(/\.foto-input \{ position: fixed;[^}]*opacity: 0;/);
    expect(html).not.toMatch(/\.foto-input \{[^}]*display:\s*none/);
  });

  it('nessuna chiave Gemini nel codice: usa quella salvata sul dispositivo', () => {
    expect(html).toContain("const API_KEY_STORAGE = 'gemini-api-key';");
    expect(html).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
  });

  it('index.html la collega e il service worker la mette in cache', () => {
    expect(leggi('index.html')).toContain('href="farmaci.html"');
    const sw = leggi('sw.js');
    expect(sw).toContain("'./farmaci.html'");
    expect(sw).toContain("'./farmaci-core.js'");
  });

  it('stesso numero e data di build di index.html (bump-build la aggiorna)', () => {
    expect(FILE_CON_BUILD).toContain('farmaci.html');
    expect(currentAppBuild(html)).toBe(currentAppBuild(leggi('index.html')));
    const data = f => leggi(f).match(/const APP_BUILD_DATE = '([^']*)';/)[1];
    expect(data('farmaci.html')).toBe(data('index.html'));
  });
});
