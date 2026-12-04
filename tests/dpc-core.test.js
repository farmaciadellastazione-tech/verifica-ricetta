import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../canale-eparine.js'; // isEnoxaparina, come nel browser
import '../dpc-core.js';
import '../dpc-liguria.js';
import { controlliFarmaci } from '../controlli-ricetta.js';

// DPC Liguria: Elenco A (circ. FF.Lig 0053/2026, in vigore dal 08/06/2026) e
// contingentati (circ. FF.Lig 0071/2026). Segnalazione dal banco del 04/12/2026:
// molte ricette DPC non riconosciute (Gemini "indovinava" l'elenco).
const { elencoDpc, cercaDpc, contingentato, controlliDpc, componenti,
  statoFineDistribuzione, csvRighe, vociDaTabella, registraElencoDpc } = globalThis;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const riga = (farmaco, extra = {}) => ({ farmaco, aic: '', principio_attivo: '', confezioni: 1, dpc: 'no', non_sostituibile: 'no', motivazione_ns: '', ...extra });

describe('elenco DPC della regione della farmacia', () => {
  it('la farmacia e\' in Liguria e l\'elenco e\' quello ligure', () => {
    expect(globalThis.REGIONE_FARMACIA).toBe('liguria');
    const el = elencoDpc();
    expect(el.regione).toBe('Liguria');
    expect(el.vigore).toBe('08/06/2026');
    expect(el.voci.length).toBeGreaterThan(400);
  });

  it('nessun elenco registrato per un\'altra regione: nessun controllo', () => {
    expect(elencoDpc('toscana')).toBeNull();
    expect(controlliDpc({ righe: [riga('Eliquis 5 mg')], elenco: elencoDpc('toscana') || undefined, ricetta: {} }).length).toBeGreaterThan(0); // senza elenco esplicito usa quello della farmacia
  });

  it('un altro elenco regionale si registra a parte e non tocca quello ligure', () => {
    const altro = registraElencoDpc('prova', {
      regione: 'Prova', nome: 'Elenco DPC', aggiornato: '01/01/2026', vigore: '01/01/2026', fonte: 'test',
      voci: [['012345678', 'APIXABAN', 'ELIQUIS 5MG 60 CPR', 0]],
    });
    expect(cercaDpc(riga('Xarelto 20 mg'), altro)).toBeNull();
    expect(cercaDpc(riga('Xarelto 20 mg'))).not.toBeNull();
  });
});

describe('cercaDpc — ogni confezione dell\'Elenco A viene riconosciuta', () => {
  const el = elencoDpc();

  it('dal codice AIC (promemoria: "(AIC) NOME")', () => {
    const mancanti = el.voci.filter(v => cercaDpc(riga(`(${v.aic}) ${v.specialita}`))?.livello !== 'aic');
    expect(mancanti.map(v => v.specialita)).toEqual([]);
  });

  it('dal solo nome stampato della specialita\' (senza AIC)', () => {
    // Unica eccezione: nome abbreviato nell'elenco ("LEV/CAR/EN MYL"), senza
    // marchio ne' principio per esteso: si riconosce da AIC o principio attivo.
    const abbreviati = /^LEV\/CAR\/EN /;
    const mancanti = el.voci.filter(v => !abbreviati.test(v.specialita) && !cercaDpc(riga(v.specialita)));
    expect(mancanti.map(v => `${v.specialita} (${v.principio})`)).toEqual([]);
  });

  it('dal principio attivo riportato da Gemini, con il nome commerciale non in elenco', () => {
    // (le due descrizioni ATC, che Gemini non scrive, sono nel test seguente)
    const atc = /^(ASSOCIAZIONI|LEVODOPA, INIBITORI)/;
    const mancanti = el.voci.filter(v => !atc.test(v.principio) && !cercaDpc(riga('MARCHIO SCONOSCIUTO', { principio_attivo: v.principio.toLowerCase() })));
    expect(mancanti.map(v => v.principio)).toEqual([]);
  });

  it('principi scritti con la descrizione ATC: Duoplavin e levodopa/carbidopa/entacapone', () => {
    expect(cercaDpc(riga('X', { principio_attivo: 'clopidogrel + acido acetilsalicilico' }))).not.toBeNull();
    expect(cercaDpc(riga('Levodopa/Carbidopa/Entacapone Mylan 100/25/200'))).not.toBeNull();
  });
});

describe('cercaDpc — farmaci scelti dall\'elenco e casi limite', () => {
  const casi = [
    ['Nustendi 180 mg/10 mg 28 cpr', 'ACIDO BEMPEDOICO + EZETIMIBE'],
    ['NILEMDO 180 MG', 'ACIDO BEMPEDOICO'],
    ['Eliquis 5 mg 60 cpr', 'APIXABAN'],
    ['Lixiana 60 mg', 'EDOXABAN'],
    ['Entresto 49/51 mg', 'SACUBITRIL + VALSARTAN'],
    ['Brilique 90 mg', 'TICAGRELOR'],
    ['Trulicity 1,5 mg 4 penne', 'DULAGLUTIDE'],
    ['Ozempic 0,5 mg', 'SEMAGLUTIDE'],
    ['Mounjaro 5 mg', 'TIRZEPATIDE'],
    ['Toujeo 300 U/ml', 'INSULINA GLARGINE'],
    ['Tresiba 100 U/ml', 'INSULINA DEGLUDEC'],
    ['Prolia 60 mg', 'DENOSUMAB'],
    ['Xolair 150 mg', 'OMALIZUMAB'],
    ['Procoralan 5 mg', 'IVABRADINA'],
    ['Tixteller 550 mg', 'RIFAXIMINA'],
    ['Repatha 140 mg', 'EVOLOCUMAB'],
    ['Exelon cerotti 9,5 mg', 'RIVASTIGMINA'],
    ['Eucreas 50/1000', /VILDAGLIPTIN.*METFORMINA|METFORMINA.*VILDAGLIPTIN/],
  ];
  for (const [farmaco, principio] of casi) {
    it(`${farmaco} → ${principio}`, () => {
      const r = cercaDpc(riga(farmaco));
      expect(r, `${farmaco} non riconosciuto`).not.toBeNull();
      if (principio instanceof RegExp) expect(r.principio.toUpperCase()).toMatch(principio);
      else expect(r.principio.toUpperCase()).toBe(principio);
    });
  }

  it('farmaci non in DPC: nessun esito', () => {
    for (const f of ['Tachipirina 1000 mg', 'Pantorc 40 mg', 'Plavix 75 mg', 'Metformina EG 500 mg', 'Totalip 20 mg', 'Ezetrol 10 mg', 'Coversyl 5 mg'])
      expect(cercaDpc(riga(f)), f).toBeNull();
    expect(cercaDpc(riga('Pantorc', { principio_attivo: 'pantoprazolo' }))).toBeNull();
    expect(cercaDpc(riga('Ezetrol', { principio_attivo: 'ezetimibe' }))).toBeNull();
    expect(cercaDpc(riga('Atozet', { principio_attivo: 'atorvastatina + ezetimibe' }))).toBeNull();
  });

  it('associazioni: serve la stessa associazione, in qualsiasi ordine', () => {
    expect(cercaDpc(riga('Janumet', { principio_attivo: 'sitagliptin + metformina' })).principio).toMatch(/SITAGLIPTIN/);
    expect(cercaDpc(riga('Janumet', { principio_attivo: 'metformina/sitagliptina' }))).not.toBeNull();
    // metformina da sola o con un farmaco che non e' in elenco: no
    expect(cercaDpc(riga('Glucophage', { principio_attivo: 'metformina' }))).toBeNull();
    expect(cercaDpc(riga('Prodotto X', { principio_attivo: 'pioglitazone + farmaco inesistente' }))).toBeNull();
    // levodopa/carbidopa (Sinemet) non e' la triplice con entacapone
    expect(cercaDpc(riga('Sinemet', { principio_attivo: 'levodopa + carbidopa' }))).toBeNull();
  });

  it('il nome con sali e forma ("Memantina cloridrato", "tacrolimus RP") e\' lo stesso principio', () => {
    expect(cercaDpc(riga('Memantina Mylan 20 mg', { principio_attivo: 'memantina cloridrato' }))).not.toBeNull();
    expect(componenti('SITAGLIPTIN FOSFATO MONOIDRATO/METFORMINA CLORIDRATO')).toEqual([['sitagliptin'], ['metformin']]);
  });

  it('esaurimento: principio tutto ad esaurimento (Jardiance) vs marchio ad esaurimento con generico in DPC (Xarelto)', () => {
    expect(cercaDpc(riga('Jardiance 10 mg')).esaurimento).toBe(true);
    const x = cercaDpc(riga('Xarelto 20 mg'));
    expect(x.esaurimento).toBe(false);
    expect(x.inDistribuzione.length).toBeGreaterThan(0);
  });

  it('il codice di esenzione o un numero corto non sono un AIC', () => {
    expect(cercaDpc(riga('(048) Tachipirina'))).toBeNull();
    expect(cercaDpc(riga('Tachipirina', { aic: '012345678' }))).toBeNull();
  });
});

describe('contingentati (circ. FF.Lig 0071/2026)', () => {
  it('Nustendi per marchio e per AIC; clozapina 100 mg di qualsiasi marchio', () => {
    expect(contingentato(riga('NUSTENDI 28 cpr'))?.nome).toMatch(/Nustendi/);
    expect(contingentato(riga('(048668026) prodotto'))?.nome).toMatch(/Nustendi/);
    expect(contingentato(riga('Clozapina Hexal 100 mg 28 cpr'))?.nome).toMatch(/Clozapina 100/);
    expect(contingentato(riga('Clozapina Hexal 25 mg 28 cpr'))).toBeNull();
    expect(contingentato(riga('Eliquis 5 mg'))).toBeNull();
  });

  it('solo contingentamenti in vigore (Duoplavin e Xarelto 10 mg sono usciti)', () => {
    const aic = elencoDpc().contingentati.voci.map(v => v.aic);
    expect(aic).not.toContain('039763091'); // Duoplavin, fine 04/03/2023
    expect(aic).not.toContain('038744076'); // Xarelto 10 mg, uscito 05/05/2021
    expect(aic).toContain('043522010'); // Sevelamer Mylan, dal 23/01/2026
  });
});

describe('controlliDpc — controlli sulle righe', () => {
  const nomiCampi = out => out.map(c => `${c.campo}:${c.stato}`);

  it('Nustendi 1 confezione: erogazione in DPC + contingentato (info), nessun allarme', () => {
    const out = controlliDpc({ righe: [riga('(048668026) NUSTENDI*28CPR RIV 180MG+10MG')], ricetta: { formato: 'dematerializzata' } });
    expect(nomiCampi(out)).toEqual(['Erogazione in DPC:info', 'DPC: farmaco contingentato:info']);
    expect(out[0].note).toMatch(/erogare in DPC/);
    expect(out[0].note).toMatch(/Elenco A DPC Liguria/);
  });

  it('Nustendi 2 confezioni: attenzione, una sola in DPC', () => {
    const out = controlliDpc({ righe: [riga('NUSTENDI 28 cpr', { confezioni: 2 })], ricetta: {} });
    const c = out.find(x => x.campo === 'DPC: farmaco contingentato');
    expect(c.stato).toBe('attenzione');
    expect(c.note).toMatch(/una confezione per ricetta/);
    expect(c.note).toMatch(/0071\/2026/);
  });

  it('due righe dello stesso contingentato si sommano', () => {
    const out = controlliDpc({ righe: [riga('Nustendi'), riga('Nustendi')], ricetta: {} });
    expect(out.find(x => x.campo === 'DPC: farmaco contingentato').stato).toBe('attenzione');
  });

  it('ricetta mista: farmaco in DPC + farmaco in convenzionata', () => {
    const out = controlliDpc({ righe: [riga('Eliquis 5 mg'), riga('Pantorc 40 mg')], ricetta: {} });
    const m = out.find(x => x.campo === 'Ricetta mista DPC + convenzionata');
    expect(m.stato).toBe('attenzione');
    expect(m.note).toMatch(/^ricetta mista/);
    expect(m.note).toMatch(/DGR Liguria 375\/2024/);
  });

  it('mista riconosciuta solo dal principio attivo: "Possibile"', () => {
    const out = controlliDpc({ righe: [riga('Normix 200', { principio_attivo: 'rifaximina' }), riga('Pantorc 40 mg')], ricetta: {} });
    expect(out.find(x => x.campo === 'Ricetta mista DPC + convenzionata').note).toMatch(/^Possibile ricetta mista/);
  });

  it('tutte le righe in DPC: nessuna ricetta mista', () => {
    const out = controlliDpc({ righe: [riga('Eliquis 5 mg'), riga('Trulicity 1,5 mg')], ricetta: {} });
    expect(out.some(x => x.campo === 'Ricetta mista DPC + convenzionata')).toBe(false);
  });

  it('nessun farmaco in DPC: nessun controllo', () => {
    expect(controlliDpc({ righe: [riga('Tachipirina'), riga('Pantorc')], ricetta: {} })).toEqual([]);
  });

  it('enoxaparina esclusa (canale-eparine.js): niente doppioni ne\' ricetta mista', () => {
    const out = controlliDpc({ righe: [riga('INHIXA*6SIR 4000UI'), riga('Pantorc')], ricetta: {}, escludi: globalThis.isEnoxaparina });
    expect(out).toEqual([]);
  });

  it('rossa di altra regione: errore; SASN: attenzione', () => {
    expect(nomiCampi(controlliDpc({ righe: [riga('Eliquis 5 mg')], ricetta: { formato: 'rossa', regione: 'altra' } })))
      .toEqual(['DPC su ricetta di altra regione:errore']);
    expect(nomiCampi(controlliDpc({ righe: [riga('Eliquis 5 mg')], ricetta: { formato: 'sasn' } })))
      .toEqual(['DPC su ricetta SASN:attenzione']);
    // con la sigla DPC scritta lo segnala gia' controlliDpcFormato
    expect(controlliDpc({ righe: [riga('Eliquis 5 mg', { dpc: 'si' })], ricetta: { formato: 'sasn' } })).toEqual([]);
  });

  it('principio ad esaurimento: avviso di uscita dalla DPC', () => {
    const out = controlliDpc({ righe: [riga('Jardiance 10 mg')], ricetta: {} });
    expect(out[0].note).toMatch(/in uscita dalla DPC/);
  });

  it('senza righe (nessuna foto): solo l\'informazione dai nomi', () => {
    const out = controlliDpc({ righe: [], nomi: ['Eliquis', 'Pantorc'], ricetta: {} });
    expect(nomiCampi(out)).toEqual(['Erogazione in DPC:info']);
  });
});

describe('controlliFarmaci include la DPC (solo SSN)', () => {
  const r = { righe: [riga('(048668026) NUSTENDI*28CPR')], ricetta: { formato: 'dematerializzata' } };
  it('SSN: controllo "Erogazione in DPC"', () => {
    expect(controlliFarmaci(r, { tipo: 'ssn', stato: 'da-spedire', oggi: new Date(2026, 11, 4) }).some(c => c.campo === 'Erogazione in DPC')).toBe(true);
  });
  it('bianca: nessun controllo DPC', () => {
    expect(controlliFarmaci(r, { tipo: 'bianca' })).toEqual([]);
  });
});

describe('lettura dell\'Elenco A (tools/build-elenco-dpc.mjs)', () => {
  it('stato dalla colonna "Fine distribuzione"', () => {
    expect(statoFineDistribuzione('')).toBe(0);
    expect(statoFineDistribuzione('ad esaurimento scorte')).toBe(1);
    expect(statoFineDistribuzione('AD ESAURIMENTO SCORTE')).toBe(1);
    expect(statoFineDistribuzione('ad esaurimento scorte, esce dalla DPC')).toBeNull();
    expect(statoFineDistribuzione('ESCE')).toBeNull();
    expect(statoFineDistribuzione('31-Aug-18')).toBeNull();
    expect(statoFineDistribuzione('12/19/19')).toBeNull();
    expect(statoFineDistribuzione('cessata commercializzazione dal 30/03/2022')).toBeNull();
    expect(statoFineDistribuzione('dal 01,12,2020 fascia C')).toBeNull();
    expect(statoFineDistribuzione('Nota ALiSa prot. n. 1516 del 23/01/2024')).toBe(0);
    expect(statoFineDistribuzione('in distribuzione contingentata/carenza, non più in Accordo Quadro n. 5849265')).toBe(0);
  });

  it('CSV con ; e virgolette -> voci, una per AIC (vince lo stato migliore)', () => {
    const csv = [
      '"FARMACI PHT DISTRIBUITI IN DPC agg 29 maggio 2026\nDATA DI ENTRATA IN VIGORE: 08/06/2026";;;;;;;',
      "ATC;DESCRIZIONE PRINCIPIO ATTIVO;AIC;DESCRIZIONE SPECIALITA' MEDICINALE;ISTRUZIONI;NOTE;Inizio distribuzione;Fine distribuzione",
      'G03BA03;TESTOSTERONE;037314010;TOSTREX 2% GEL;;;1-Mar-18;ESCE',
      'G03BA03;TESTOSTERONE;037314010;TOSTREX 2% GEL;;;1-Mar-18;',
      'N05AX08;RISPERIDONE;28752095;"RISPERDAL GOCCE ORALI, SOLUZ 100 ML";;;1-Sep-20;ad esaurimento',
      'A10BK03;EMPAGLIFLOZIN;043443136;JARDIANCE*10MG 28CPR RIV;;;1-Mar-18;31-Aug-18',
    ].join('\r\n');
    expect(vociDaTabella(csvRighe(csv))).toEqual([
      ['028752095', 'RISPERIDONE', 'RISPERDAL GOCCE ORALI, SOLUZ 100 ML', 1, 'ad esaurimento'],
      ['037314010', 'TESTOSTERONE', 'TOSTREX 2% GEL', 0],
    ]);
  });

  it('dpc-liguria.js: una voce per riga dentro i marcatori <elenco-a>', () => {
    const src = readFileSync(resolve(ROOT, 'dpc-liguria.js'), 'utf8');
    const blocco = src.split('/* <elenco-a> */')[1].split('/* </elenco-a> */')[0];
    const righe = blocco.split('\n').map(l => l.trim()).filter(Boolean);
    expect(righe.length).toBe(elencoDpc().voci.length);
    for (const l of righe) expect(l).toMatch(/^\["\d{9}",/);
  });
});

// Code review del 04/12/2026 prima del merge su main.
describe('review 04/12/2026 — alfa/beta distinguono il principio attivo', () => {
  it('interferone beta non e\' interferone alfa', () => {
    expect(cercaDpc(riga('AVONEX', { principio_attivo: 'interferone beta-1a' }))).toBeNull();
    expect(cercaDpc(riga('REBIF 44 mcg', { principio_attivo: 'interferone beta-1a' }))).toBeNull();
    expect(cercaDpc(riga('BETAFERON', { principio_attivo: 'interferone beta-1b' }))).toBeNull();
    expect(cercaDpc(riga('INTERFERONE BETA 1A 30 MCG'))).toBeNull();
    expect(controlliDpc({ righe: [riga('AVONEX', { principio_attivo: 'interferone beta-1a' })], ricetta: { formato: 'rossa', regione: 'altra' } })).toEqual([]);
  });
  it('interferone alfa e darbepoetina restano riconosciuti', () => {
    expect(cercaDpc(riga('X', { principio_attivo: 'interferone alfa-2b' }))?.principio).toMatch(/INTERFERONE ALFA/);
    expect(cercaDpc(riga('X', { principio_attivo: 'darbepoetina alfa' }))?.principio).toBe('DARBEPOETINA ALFA');
    expect(cercaDpc(riga('X', { principio_attivo: 'darbepoetina' }))?.principio).toBe('DARBEPOETINA ALFA');
  });
});

describe('review 04/12/2026 — contingentati anche senza AIC', () => {
  it('per nome e dosaggio della confezione', () => {
    expect(contingentato(riga('OZEMPIC 1MG 1 PENNA'))?.nome).toBe('Ozempic 1 mg 1 penna');
    expect(contingentato(riga('Ozempic*1 penna 0,5 mg'))?.nome).toBe('Ozempic 0,5 mg 1 penna');
    expect(contingentato(riga('OZEMPIC 0,25MG 1 PENNA'))).toBeNull();
    expect(contingentato(riga('TRULICITY*1,5MG 4PEN PRER.'))?.nome).toMatch(/Trulicity 1,5/);
    expect(contingentato(riga('Trulicity 3 mg 4 penne'))).toBeNull();
    expect(contingentato(riga('QUETIAPINA ACCORD 150MG 60CPR RP'))?.nome).toMatch(/Quetiapina Accord 150/);
    expect(contingentato(riga('QUETIAPINA DOC 150MG 60CPR RP'))).toBeNull();
  });
  it('clozapina 100 mg di ogni marchio (Leponex) dal principio attivo', () => {
    expect(contingentato(riga('Leponex 100 mg 28 cpr', { principio_attivo: 'clozapina' }))?.nome).toMatch(/Clozapina 100/);
    expect(contingentato(riga('Leponex 25 mg 28 cpr', { principio_attivo: 'clozapina' }))).toBeNull();
  });
  it('rossa senza AIC con Ozempic 1 mg x 2: attenzione', () => {
    const out = controlliDpc({ righe: [riga('OZEMPIC 1MG 1 PENNA', { confezioni: 2 })], ricetta: { formato: 'rossa', regione: 'liguria' } });
    expect(out.find(x => x.campo === 'DPC: farmaco contingentato')?.stato).toBe('attenzione');
  });
  it('contingentato non in Elenco A: nessun avviso di contingentamento', () => {
    const out = controlliDpc({ righe: [riga('(041195049) QUENTIAX 25mg', { confezioni: 2 }), riga('Eliquis 5 mg')], ricetta: {} });
    expect(out.some(x => x.campo === 'DPC: farmaco contingentato')).toBe(false);
  });
});

describe('review 04/12/2026 — canale e ricetta mista', () => {
  it('rossa di altra regione riconosciuta solo dal principio: attenzione, non errore', () => {
    const out = controlliDpc({ righe: [riga('CLOPIDOGREL DOC 75 MG 28 CPR')], ricetta: { formato: 'rossa', regione: 'altra' } });
    expect(out.map(c => `${c.campo}:${c.stato}`)).toEqual(['DPC su ricetta di altra regione:attenzione']);
    expect(out[0].note).toMatch(/verificare/);
  });
  it('rossa di altra regione: errore per i certi, attenzione per gli incerti', () => {
    const out = controlliDpc({ righe: [riga('Eliquis 5 mg'), riga('CLOPIDOGREL DOC 75 MG')], ricetta: { formato: 'rossa', regione: 'altra' } });
    expect(out.map(c => c.stato).sort()).toEqual(['attenzione', 'errore']);
  });
  it('enoxaparina sulla ricetta non spegne la ricetta mista fra gli altri farmaci', () => {
    const out = controlliDpc({ righe: [riga('INHIXA*6SIR 4000UI'), riga('ELIQUIS 5MG'), riga('TACHIPIRINA 1000')], ricetta: {}, escludi: globalThis.isEnoxaparina });
    const m = out.find(x => x.campo === 'Ricetta mista DPC + convenzionata');
    expect(m?.note).toMatch(/ELIQUIS/);
    expect(m.note).not.toMatch(/INHIXA/);
  });
});

describe('review 04/12/2026 — aggiornamento dell\'elenco', () => {
  const { impostaCampoElenco, testoCsv } = globalThis;
  it('uscita dalla DPC con data futura: la voce resta fino a quella data', () => {
    expect(statoFineDistribuzione('esce dalla DPC dal 01/03/2027', '08/06/2026')).toBe(0);
    expect(statoFineDistribuzione('31/12/2027', '08/06/2026')).toBe(0);
    expect(statoFineDistribuzione('ad esaurimento scorte, esce dalla DPC il 30/09/2026', '08/06/2026')).toBe(1);
    expect(statoFineDistribuzione('esce dalla DPC dal 01/03/2026', '08/06/2026')).toBeNull();
    expect(statoFineDistribuzione('31-Aug-28', '08/06/2026')).toBe(0);
  });
  it('vociDaTabella tiene la voce in uscita futura con la nota', () => {
    const csv = [
      'ATC;PRINCIPIO ATTIVO;AIC;SPECIALITA;Fine distribuzione',
      'X;APIXABAN;043221010;ELIQUIS 5MG;esce dalla DPC dal 01/03/2027',
    ].join('\n');
    expect(vociDaTabella(csvRighe(csv), '08/06/2026')).toEqual([['043221010', 'APIXABAN', 'ELIQUIS 5MG', 0, 'esce dalla DPC dal 01/03/2027']]);
  });
  it('fonte con apostrofo e $: il file resta JavaScript valido a ogni giro', () => {
    let src = "x = {\n  fonte: 'circ. FF.Lig 0053/2026',\n  vigore: '08/06/2026',\n};";
    src = impostaCampoElenco(src, 'fonte', "circ. dell'ASL $& 12/2027");
    src = impostaCampoElenco(src, 'fonte', "circ. dell'ASL 13/2027");
    src = impostaCampoElenco(src, 'vigore', '01/01/2027');
    const x = new Function(src + '; return x;')();
    expect(x).toEqual({ fonte: "circ. dell'ASL 13/2027", vigore: '01/01/2027' });
  });
  it('CSV salvato da Excel in italiano (Windows-1252): accenti e µ corretti', () => {
    const latin = Uint8Array.from([...'SPECIALITA;X\nFOO 5'].map(c => c.charCodeAt(0)).concat([0xB5, 0x67, 0x3B, 0xC0]));
    expect(testoCsv(latin)).toBe('SPECIALITA;X\nFOO 5µg;À');
    expect(testoCsv(new TextEncoder().encode('FOO 5µg;À'))).toBe('FOO 5µg;À');
  });
});

describe('review 04/12/2026 — voci con data di uscita', () => {
  it('ad esaurimento con data di cessata commercializzazione passata: resta ad esaurimento', () => {
    expect(statoFineDistribuzione('ad esaurimento scorta cessata commercializzazione definitiva della ditta dal 30/09/2023', '08/06/2026')).toBe(1);
  });
  it('voce in distribuzione con uscita: vale fino a quella data', () => {
    const el = registraElencoDpc('test-uscita', { regione: 'Test', nome: 'Elenco test', voci: [
      ['000000001', 'APIXABAN', 'ELIQUIS 5MG', 0, 'esce dalla DPC dal 01/03/2020'],
      ['000000002', 'RIVAROXABAN', 'XARELTO 20MG', 0, 'esce dalla DPC dal 01/03/2099'],
    ] });
    expect(cercaDpc({ farmaco: 'ELIQUIS 5MG' }, el)).toBeNull();
    expect(cercaDpc({ farmaco: '(000000001) ELIQUIS' }, el)).toBeNull();
    expect(cercaDpc({ farmaco: 'XARELTO 20MG' }, el)?.principio).toBe('RIVAROXABAN');
    const out = controlliDpc({ righe: [{ farmaco: '(000000002) XARELTO 20MG', confezioni: 1 }], ricetta: {}, elenco: el });
    expect(out[0].note).toMatch(/esce dalla DPC dal 01\/03\/2099/);
  });
});
