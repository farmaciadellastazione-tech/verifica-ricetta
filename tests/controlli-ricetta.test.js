import { describe, it, expect } from 'vitest';
import '../canale-eparine.js'; // isEnoxaparina su globalThis, come nel browser
import {
  siglaDpcDaRighe, controlliConfezioni, controlliNonSostituibile,
  controlliDpcFormato, controlliRicetta,
} from '../controlli-ricetta.js';

// Gemini riporta le righe; le decisioni le prende questo modulo.
// Fonti: circ. FF.Lig 0107/2026 (sigla DPC per riga), 0047/2024 + DGR 375/2024
// (ricetta mista), 0079/2026 + Nota Regione 0403432/2026 (confezioni per
// ricetta), Disciplinare DPC 2023 - Delibera ALiSa 130/2023 (rossa di altra
// regione, SASN, non sostituibilita').

const riga = (farmaco, dpc = 'no', extra = {}) => ({ farmaco, dpc, confezioni: 1, non_sostituibile: 'no', motivazione_ns: '', ...extra });

describe('siglaDpcDaRighe — sigla DPC dell\'enoxaparina ricavata dalle righe', () => {
  it('enoxaparina con DPC e nessun\'altra riga → presente', () => {
    expect(siglaDpcDaRighe([riga('INHIXA 4000UI', 'si')])).toBe('presente');
  });

  it('enoxaparina senza DPC e nessuna sigla altrove → assente', () => {
    expect(siglaDpcDaRighe([riga('Clexane 4000', 'no'), riga('Tachipirina', 'no')])).toBe('assente');
  });

  it('enoxaparina con DPC e altro farmaco senza → mista', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'si'), riga('Pantoprazolo', 'no')])).toBe('mista');
  });

  it('enoxaparina senza DPC e altro farmaco con DPC → mista', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'no'), riga('Eliquis', 'si')])).toBe('mista');
  });

  it('due righe di enoxaparina con sigle diverse → mista', () => {
    expect(siglaDpcDaRighe([riga('Inhixa 4000', 'si'), riga('Inhixa 6000', 'no')])).toBe('mista');
  });

  it('mista provata anche se un\'altra riga e\' illeggibile', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'si'), riga('Pantoprazolo', 'no'), riga('???', 'illeggibile')])).toBe('mista');
  });

  it('enoxaparina con DPC e altra riga illeggibile → presente (basta la riga dell\'enoxaparina)', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'si'), riga('???', 'illeggibile')])).toBe('presente');
  });

  it('enoxaparina senza DPC e altra riga illeggibile → non_visibile (potrebbe essere mista)', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'no'), riga('???', 'illeggibile')])).toBe('non_visibile');
  });

  it('sigla dell\'enoxaparina illeggibile → non_visibile', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'illeggibile')])).toBe('non_visibile');
  });

  it('nessuna riga di enoxaparina o righe assenti → non_visibile', () => {
    expect(siglaDpcDaRighe([riga('Tachipirina', 'no')])).toBe('non_visibile');
    expect(siglaDpcDaRighe([])).toBe('non_visibile');
    expect(siglaDpcDaRighe(undefined)).toBe('non_visibile');
  });

  it('valori di Gemini con maiuscole o sinonimi (si/sì/true, no/false)', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'SÌ')])).toBe('presente');
    expect(siglaDpcDaRighe([riga('Inhixa', true)])).toBe('presente');
    expect(siglaDpcDaRighe([riga('Inhixa', 'No')])).toBe('assente');
    expect(siglaDpcDaRighe([riga('Inhixa', false)])).toBe('assente');
    expect(siglaDpcDaRighe([riga('Inhixa', 'boh')])).toBe('non_visibile');
  });
});

describe('controlliConfezioni — confezioni per ricetta SSN (circ. FF.Lig 0079/2026)', () => {
  it('2 confezioni senza esenzione → nessun avviso', () => {
    expect(controlliConfezioni({ righe: [riga('A', 'no', { confezioni: 2 })], esenzione: '' })).toEqual([]);
  });

  it('3 confezioni senza esenzione → attenzione, cita il limite di 2 e la circolare', () => {
    const c = controlliConfezioni({ righe: [riga('A', 'no', { confezioni: 2 }), riga('B', 'no', { confezioni: 1 })], esenzione: '' });
    expect(c).toHaveLength(1);
    expect(c[0].stato).toBe('attenzione');
    expect(c[0].note).toMatch(/3 confezioni/);
    expect(c[0].note).toMatch(/0079/);
  });

  it('3 confezioni con esenzione per patologia → nessun avviso; 4 → attenzione (max 3 e 60 giorni)', () => {
    expect(controlliConfezioni({ righe: [riga('A', 'no', { confezioni: 3 })], esenzione: '013' })).toEqual([]);
    const c = controlliConfezioni({ righe: [riga('A', 'no', { confezioni: 4 })], esenzione: '013' });
    expect(c[0].stato).toBe('attenzione');
    expect(c[0].note).toMatch(/60 giorni/);
  });

  it('TDL01 (oppiacei per terapia del dolore) → fino a 6 su rossa/dematerializzata', () => {
    expect(controlliConfezioni({ righe: [riga('Oxycontin', 'no', { confezioni: 6 })], esenzione: 'TDL01' })).toEqual([]);
    expect(controlliConfezioni({ righe: [riga('Oxycontin', 'no', { confezioni: 7 })], esenzione: 'tdl01' })[0].stato).toBe('attenzione');
  });

  it('l\'avviso ricorda le eccezioni fino a 6 (antibiotici monodose, fleboclisi, interferone)', () => {
    const c = controlliConfezioni({ righe: [riga('A', 'no', { confezioni: 3 })], esenzione: '' });
    expect(c[0].note).toMatch(/monodose/);
    expect(c[0].note).toMatch(/fleboclisi/);
    expect(c[0].note).toMatch(/interferone/);
  });

  it('numero di confezioni illeggibile su una riga → nessuna conclusione (niente avviso)', () => {
    expect(controlliConfezioni({ righe: [riga('A', 'no', { confezioni: 2 }), riga('B', 'no', { confezioni: null })], esenzione: '' })).toEqual([]);
  });

  it('confezioni scritte come testo numerico ("2") vengono contate', () => {
    expect(controlliConfezioni({ righe: [riga('A', 'no', { confezioni: '2' }), riga('B', 'no', { confezioni: '1' })], esenzione: '' })).toHaveLength(1);
  });
});

describe('controlliNonSostituibile — clausola senza motivazione (Disciplinare DPC 2023, A.2)', () => {
  it('non sostituibile con motivazione 1-4 → nessun avviso', () => {
    expect(controlliNonSostituibile({ righe: [riga('Eutirox', 'no', { non_sostituibile: 'si', motivazione_ns: '1' })] })).toEqual([]);
  });

  it('non sostituibile senza motivazione → attenzione con il nome del farmaco', () => {
    const c = controlliNonSostituibile({ righe: [riga('Eutirox', 'no', { non_sostituibile: 'si', motivazione_ns: '' })] });
    expect(c).toHaveLength(1);
    expect(c[0].stato).toBe('attenzione');
    expect(c[0].note).toMatch(/Eutirox/);
    expect(c[0].note).toMatch(/motivazione/);
  });

  it('motivazione non valida (es. "7") → attenzione', () => {
    expect(controlliNonSostituibile({ righe: [riga('X', 'no', { non_sostituibile: 'si', motivazione_ns: '7' })] })).toHaveLength(1);
  });

  it('clausola assente o illeggibile → nessun avviso', () => {
    expect(controlliNonSostituibile({ righe: [riga('X'), riga('Y', 'no', { non_sostituibile: 'illeggibile' })] })).toEqual([]);
  });
});

describe('controlliDpcFormato — farmaci DPC su rossa di altra regione o SASN (Disciplinare DPC 2023, E.11)', () => {
  it('sigla DPC su rossa di altra regione → errore: non dispensabile in DPC', () => {
    const c = controlliDpcFormato({ righe: [riga('Eliquis', 'si')], formato: 'rossa', regione: 'altra' });
    expect(c).toHaveLength(1);
    expect(c[0].stato).toBe('errore');
    expect(c[0].note).toMatch(/altra regione/i);
  });

  it('sigla DPC su dematerializzata di altra regione → nessun avviso (dispensabile come i liguri)', () => {
    expect(controlliDpcFormato({ righe: [riga('Eliquis', 'si')], formato: 'dematerializzata', regione: 'altra' })).toEqual([]);
  });

  it('sigla DPC su rossa ligure → nessun avviso', () => {
    expect(controlliDpcFormato({ righe: [riga('Eliquis', 'si')], formato: 'rossa', regione: 'liguria' })).toEqual([]);
  });

  it('sigla DPC su ricetta SASN → attenzione: si eroga in convenzionata', () => {
    const c = controlliDpcFormato({ righe: [riga('Eliquis', 'si')], formato: 'sasn', regione: '' });
    expect(c[0].stato).toBe('attenzione');
    expect(c[0].note).toMatch(/convenzionat/i);
  });

  it('nessuna riga con sigla DPC → nessun avviso', () => {
    expect(controlliDpcFormato({ righe: [riga('Eliquis', 'no')], formato: 'rossa', regione: 'altra' })).toEqual([]);
  });
});

describe('controlliRicetta — insieme dei controlli per il risultato', () => {
  const r = { righe: [riga('A', 'si', { confezioni: 3 })], ricetta: { formato: 'rossa', regione: 'altra', esenzione: '' } };

  it('su SSN somma confezioni + DPC/formato + non sostituibilita\'', () => {
    const c = controlliRicetta(r, { tipo: 'ssn' });
    expect(c.map(x => x.stato).sort()).toEqual(['attenzione', 'errore']);
    for (const x of c) { expect(typeof x.campo).toBe('string'); expect(typeof x.note).toBe('string'); }
  });

  it('su bianca o stupefacenti non aggiunge controlli SSN', () => {
    expect(controlliRicetta(r, { tipo: 'bianca' })).toEqual([]);
    expect(controlliRicetta(r, { tipo: 'stupefacenti' })).toEqual([]);
  });

  it('risposta di Gemini senza righe o senza ricetta → nessun controllo, nessun errore JS', () => {
    expect(controlliRicetta({}, { tipo: 'ssn' })).toEqual([]);
    expect(controlliRicetta(null, { tipo: 'ssn' })).toEqual([]);
  });
});

// code review build 152: foto tagliata, esenzioni non per patologia.
describe('siglaDpcDaRighe — "assente" solo se tutte le righe sono nella foto', () => {
  it('righe non complete (zona tagliata) e nessuna sigla → non_visibile, non assente', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'no')], { complete: false })).toBe('non_visibile');
  });

  it('righe complete e nessuna sigla → assente', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'no')], { complete: true })).toBe('assente');
  });

  it('mista e presente non dipendono dalla completezza', () => {
    expect(siglaDpcDaRighe([riga('Inhixa', 'si'), riga('Pantorc', 'no')], { complete: false })).toBe('mista');
    expect(siglaDpcDaRighe([riga('Inhixa', 'si')], { complete: false })).toBe('presente');
  });
});

describe('controlliConfezioni — solo le esenzioni per patologia alzano il limite a 3', () => {
  const tre = [riga('A', 'no', { confezioni: 3 })];
  it('esenzioni per reddito (E01-E04) → limite 2', () => {
    for (const es of ['E01', 'E02', 'e04']) expect(controlliConfezioni({ righe: tre, esenzione: es })).toHaveLength(1);
  });

  it('"non esente" scritto in vari modi → limite 2', () => {
    for (const es of ['N', 'NO', 'NON ESENTE', '-', '---', 'nessuna']) expect(controlliConfezioni({ righe: tre, esenzione: es })).toHaveLength(1);
  });

  it('"TDL 01" con lo spazio vale come TDL01', () => {
    expect(controlliConfezioni({ righe: [riga('Oxycontin', 'no', { confezioni: 6 })], esenzione: 'TDL 01' })).toEqual([]);
  });

  it('codici di patologia o malattia rara → limite 3', () => {
    for (const es of ['013', '048', 'RDG010', '0A02']) expect(controlliConfezioni({ righe: tre, esenzione: es })).toEqual([]);
  });
});

// code review build 153: righe e dati della ricetta vengono solo dalla foto.
import { righeDaUsare } from '../controlli-ricetta.js';

describe('righeDaUsare — righe e dati della ricetta solo da una foto vista', () => {
  const risultato = { righe: [riga('Inhixa', 'no')], ricetta: { formato: 'rossa', regione: 'liguria', righe_complete: 'true', esenzione: '' } };

  it('con foto: righe e ricetta della risposta, righe_complete normalizzato a booleano', () => {
    const d = righeDaUsare({ risultato, conFoto: true, precedenti: null });
    expect(d.righe).toHaveLength(1);
    expect(d.ricetta.formato).toBe('rossa');
    expect(d.ricetta.righe_complete).toBe(true);
  });

  it('con foto: righe_complete assente o non vero → false', () => {
    expect(righeDaUsare({ risultato: { righe: [], ricetta: {} }, conFoto: true }).ricetta.righe_complete).toBe(false);
    expect(righeDaUsare({ risultato: { ricetta: { righe_complete: 'boh' } }, conFoto: true }).ricetta.righe_complete).toBe(false);
  });

  it('senza foto e senza analisi precedente: niente righe, niente formato (non si inventano dal modulo)', () => {
    expect(righeDaUsare({ risultato, conFoto: false, precedenti: null })).toEqual({ righe: [], ricetta: {} });
  });

  it('senza foto ("Correggi e riverifica"): restano le righe lette dalla foto precedente', () => {
    const precedenti = righeDaUsare({ risultato, conFoto: true });
    expect(righeDaUsare({ risultato: { righe: [], ricetta: { formato: 'sasn' } }, conFoto: false, precedenti })).toBe(precedenti);
  });
});

describe('controlliConfezioni — altre forme di "non esente"', () => {
  const tre = [riga('A', 'no', { confezioni: 3 })];
  it('"nessuna esenzione", "NON_ESENTE", "N.", "null", "none" → limite 2', () => {
    for (const es of ['nessuna esenzione', 'NON_ESENTE', 'N.', 'null', 'none', 'non esente per reddito'])
      expect(controlliConfezioni({ righe: tre, esenzione: es })).toHaveLength(1);
  });
});

// code review build 154: piu' codici di esenzione sulla stessa ricetta.
describe('controlliConfezioni — piu\' codici di esenzione', () => {
  const tre = [riga('A', 'no', { confezioni: 3 })];
  it('"048/E01", "013, 048", "048+E01" → vale il codice di patologia (limite 3)', () => {
    for (const es of ['048/E01', '013, 048', '048+E01', 'E02; 013']) expect(controlliConfezioni({ righe: tre, esenzione: es })).toEqual([]);
  });

  it('"TDL01, 048" → vale TDL01 (limite 6)', () => {
    expect(controlliConfezioni({ righe: [riga('Oxycontin', 'no', { confezioni: 6 })], esenzione: 'TDL01, 048' })).toEqual([]);
  });

  it('solo codici di reddito ("E01/E02") → limite 2', () => {
    expect(controlliConfezioni({ righe: tre, esenzione: 'E01/E02' })).toHaveLength(1);
  });
});

// code review build 155: codici separati da spazio, trattino o "e".
describe('controlliConfezioni — codici di esenzione separati da spazio, trattino o "e"', () => {
  const tre = [riga('A', 'no', { confezioni: 3 })];
  it('"E01 E02" e "E01-E02" → solo reddito, limite 2', () => {
    for (const es of ['E01 E02', 'E01-E02']) expect(controlliConfezioni({ righe: tre, esenzione: es })).toHaveLength(1);
  });

  it('"048 TDL01" → TDL01 (limite 6); "TDL 01" resta TDL01', () => {
    const sei = [riga('Oxycontin', 'no', { confezioni: 6 })];
    expect(controlliConfezioni({ righe: sei, esenzione: '048 TDL01' })).toEqual([]);
    expect(controlliConfezioni({ righe: sei, esenzione: 'TDL 01' })).toEqual([]);
  });

  it('"048 e E01" → codice di patologia, limite 3', () => {
    expect(controlliConfezioni({ righe: tre, esenzione: '048 e E01' })).toEqual([]);
  });
});

// code review build 156: esenzione come elenco di codici; spazi e trattini dentro un codice.
describe('controlliConfezioni — esenzione come elenco o con spazi dentro il codice', () => {
  const tre = [riga('A', 'no', { confezioni: 3 })];
  it('elenco di codici dallo schema: ["048", "E01"] → patologia (limite 3); ["E01"] → reddito (limite 2)', () => {
    expect(controlliConfezioni({ righe: tre, esenzione: ['048', 'E01'] })).toEqual([]);
    expect(controlliConfezioni({ righe: tre, esenzione: ['E01'] })).toHaveLength(1);
    expect(controlliConfezioni({ righe: tre, esenzione: [] })).toHaveLength(1);
  });

  it('"E 01" e "E-01" sono reddito (limite 2), non il codice "01"', () => {
    for (const es of ['E 01', 'E-01', ['E 01']]) expect(controlliConfezioni({ righe: tre, esenzione: es })).toHaveLength(1);
  });

  it('"RF 0280" resta RF0280 nel messaggio', () => {
    const c = controlliConfezioni({ righe: [riga('A', 'no', { confezioni: 4 })], esenzione: 'RF 0280' });
    expect(c[0].note).toMatch(/RF0280/);
  });

  it('"NON ESENTE 048" → nessuna esenzione (limite 2)', () => {
    expect(controlliConfezioni({ righe: tre, esenzione: 'NON ESENTE 048' })).toHaveLength(1);
  });

  it('"T.D.L. 01" vale TDL01 (limite 6)', () => {
    expect(controlliConfezioni({ righe: [riga('Oxycontin', 'no', { confezioni: 6 })], esenzione: 'T.D.L. 01' })).toEqual([]);
  });
});

// code review build 157: parole di etichetta davanti al codice, "TDL 1".
describe('controlliConfezioni — etichette davanti al codice e TDL senza zero', () => {
  const tre = [riga('A', 'no', { confezioni: 3 })];
  it('"ESENZIONE 048", "ESENTE 048", "CODICE 048", "COD. 048" → 048 (limite 3)', () => {
    for (const es of ['ESENZIONE 048', 'ESENTE 048', 'CODICE 048', 'COD. 048']) expect(controlliConfezioni({ righe: tre, esenzione: es })).toEqual([]);
  });

  it('"TDL 1" e "TDL1" valgono TDL01 (limite 6)', () => {
    const sei = [riga('Oxycontin', 'no', { confezioni: 6 })];
    for (const es of ['TDL 1', 'TDL1']) expect(controlliConfezioni({ righe: sei, esenzione: es })).toEqual([]);
  });
});

// Paxlovid (avviso Federfarma SP 08/08/2024; circ. FF.Lig 0154 e 0163/2025) e
// Rybelsus (circ. FF.Lig 0016/2026, Nota Regione Liguria 50839 del 30/01/2026).
import { controlliFarmaci } from '../controlli-ricetta.js';

describe('controlliFarmaci — Paxlovid', () => {
  const pax = (extra = {}) => riga('PAXLOVID 150MG+100MG', 'no', extra);
  const oggi = new Date(2026, 11, 2); // 02/12/2026

  it('su ricetta rossa cartacea → errore: solo dematerializzata', () => {
    const c = controlliFarmaci({ righe: [pax()], ricetta: { formato: 'rossa' } }, { tipo: 'ssn', data: '01/12/2026', oggi });
    expect(c.some(x => x.stato === 'errore' && /dematerializzata/i.test(x.note))).toBe(true);
  });

  it('piu\' di una confezione → errore', () => {
    const c = controlliFarmaci({ righe: [pax({ confezioni: 2 })], ricetta: { formato: 'dematerializzata' } }, { tipo: 'ssn', data: '01/12/2026', oggi });
    expect(c.some(x => x.stato === 'errore' && /una confezione/i.test(x.note))).toBe(true);
  });

  it('validita\' 5 giorni compresa la data: prescritta il 28/11 vale fino al 02/12, il 27/11 e\' scaduta', () => {
    const ok = controlliFarmaci({ righe: [pax()], ricetta: { formato: 'dematerializzata' } }, { tipo: 'ssn', data: '28/11/2026', oggi });
    expect(ok.some(x => x.stato === 'errore')).toBe(false);
    const ko = controlliFarmaci({ righe: [pax()], ricetta: { formato: 'dematerializzata' } }, { tipo: 'ssn', data: '27/11/2026', oggi });
    expect(ko.some(x => x.stato === 'errore' && /scadut/i.test(x.note))).toBe(true);
  });

  it('data dal campo del modulo (yyyy-mm-dd) accettata', () => {
    const ko = controlliFarmaci({ righe: [pax()], ricetta: { formato: 'dematerializzata' } }, { tipo: 'ssn', data: '2026-11-20', oggi });
    expect(ko.some(x => /scadut/i.test(x.note))).toBe(true);
  });

  it('ricetta gia\' spedita: niente controllo di validita\' (la data di spedizione non e\' nota)', () => {
    const c = controlliFarmaci({ righe: [pax()], ricetta: { formato: 'dematerializzata' } }, { tipo: 'ssn', stato: 'gia-spedita', data: '20/11/2026', oggi });
    expect(c.some(x => /scadut/i.test(x.note))).toBe(false);
  });

  it('sempre un\'informazione su DPC e confezione estera (AIC 700221272)', () => {
    const c = controlliFarmaci({ righe: [pax()], ricetta: { formato: 'dematerializzata' } }, { tipo: 'ssn', data: '01/12/2026', oggi });
    const info = c.find(x => x.stato === 'info');
    expect(info.note).toMatch(/DPC/);
    expect(info.note).toMatch(/700221272/);
    expect(c.filter(x => x.stato !== 'info')).toEqual([]);
  });

  it('riconosce anche il principio attivo (nirmatrelvir) e ignora le ricette non SSN', () => {
    expect(controlliFarmaci({ righe: [riga('nirmatrelvir/ritonavir')], ricetta: { formato: 'rossa' } }, { tipo: 'ssn', data: '01/12/2026', oggi }).some(x => x.stato === 'errore')).toBe(true);
    expect(controlliFarmaci({ righe: [pax()], ricetta: { formato: 'rossa' } }, { tipo: 'bianca', data: '01/12/2026', oggi })).toEqual([]);
  });
});

describe('controlliFarmaci — Rybelsus', () => {
  const oggi = new Date(2026, 11, 2);
  it('sempre un\'informazione: dosaggio prescritto senza sostituzioni ed equivalenze', () => {
    const c = controlliFarmaci({ righe: [riga('RYBELSUS 4 MG 30 CPR')] }, { tipo: 'ssn', oggi });
    expect(c).toHaveLength(1);
    expect(c[0].stato).toBe('info');
    expect(c[0].note).toMatch(/senza sostituzion/i);
    expect(c[0].note).toMatch(/3 mg = 1,5 mg/);
  });

  it('vecchia formulazione (3, 7 o 14 mg) → attenzione con la procedura (medico, poi clausola di salvaguardia e mail ASL)', () => {
    for (const f of ['RYBELSUS 7 MG', 'Rybelsus 14mg', 'rybelsus 3 mg 30 cpr']) {
      const c = controlliFarmaci({ righe: [riga(f)] }, { tipo: 'ssn', oggi });
      const a = c.find(x => x.stato === 'attenzione');
      expect(a).toBeTruthy();
      expect(a.note).toMatch(/medico/i);
      expect(a.note).toMatch(/salvaguardia/i);
      expect(a.note).toMatch(/farter@asl5\.liguria\.it/);
    }
  });

  it('nuova formulazione (1,5, 4 o 9 mg) → solo informazione', () => {
    for (const f of ['RYBELSUS 1,5 MG', 'RYBELSUS 9 mg']) {
      expect(controlliFarmaci({ righe: [riga(f)] }, { tipo: 'ssn', oggi }).every(x => x.stato === 'info')).toBe(true);
    }
  });
});

describe('controlliFarmaci — nessun farmaco interessato', () => {
  it('righe senza Paxlovid ne\' Rybelsus, o risposta vuota → nessun controllo', () => {
    expect(controlliFarmaci({ righe: [riga('Tachipirina')] }, { tipo: 'ssn', oggi: new Date() })).toEqual([]);
    expect(controlliFarmaci(null, { tipo: 'ssn' })).toEqual([]);
  });
});

// code review build 159.
describe('controlliFarmaci — farmaco dal modulo, data illeggibile, formati, errori bloccanti', () => {
  const oggi = new Date(2026, 11, 2);

  it('Paxlovid scritto solo nel modulo (nessuna riga): validita\' e informazione', () => {
    const c = controlliFarmaci({ righe: [], ricetta: {} }, { tipo: 'ssn', data: '20/11/2026', oggi, farmaciModulo: ['PAXLOVID'] });
    expect(c.some(x => /scadut/i.test(x.note))).toBe(true);
    expect(c.some(x => x.stato === 'info')).toBe(true);
  });

  it('Rybelsus 14 mg solo nel modulo o tra i farmaci letti → attenzione vecchia formulazione', () => {
    const c = controlliFarmaci({ righe: [] }, { tipo: 'ssn', oggi, farmaciModulo: ['', 'Rybelsus 14 mg'] });
    expect(c.some(x => x.stato === 'attenzione')).toBe(true);
  });

  it('Paxlovid con data illeggibile → attenzione: verificare a mano i 5 giorni', () => {
    const c = controlliFarmaci({ righe: [riga('Paxlovid')], ricetta: { formato: 'dematerializzata' } }, { tipo: 'ssn', data: '', oggi });
    expect(c.some(x => x.stato === 'attenzione' && /5 giorni/.test(x.note))).toBe(true);
  });

  it('Paxlovid su bianca o ricalco → errore; su SASN → attenzione (esiste anche dematerializzata)', () => {
    for (const formato of ['bianca', 'ricalco'])
      expect(controlliFarmaci({ righe: [riga('Paxlovid')], ricetta: { formato } }, { tipo: 'ssn', data: '01/12/2026', oggi }).some(x => x.stato === 'errore')).toBe(true);
    const s = controlliFarmaci({ righe: [riga('Paxlovid')], ricetta: { formato: 'sasn' } }, { tipo: 'ssn', data: '01/12/2026', oggi });
    expect(s.some(x => x.stato === 'errore')).toBe(false);
    expect(s.some(x => x.stato === 'attenzione' && /dematerializzata/i.test(x.note))).toBe(true);
  });

  it('gli errori Paxlovid sono bloccanti (ricetta non valida); il campo validita\' rimanda alla data', () => {
    const c = controlliFarmaci({ righe: [riga('Paxlovid')], ricetta: { formato: 'rossa' } }, { tipo: 'ssn', data: '20/11/2026', oggi });
    for (const e of c.filter(x => x.stato === 'errore')) expect(e.bloccante).toBe(true);
    expect(c.find(x => /scadut/i.test(x.note)).campo).toMatch(/data/i);
  });
});

// code review build 160.
describe('controlliFarmaci — Paxlovid con formato sconosciuto o quantita\' illeggibile', () => {
  const oggi = new Date(2026, 11, 2);
  it('formato sconosciuto (es. senza foto) → attenzione: confermare che sia dematerializzata', () => {
    const c = controlliFarmaci({ righe: [], ricetta: {} }, { tipo: 'ssn', data: '01/12/2026', oggi, farmaciModulo: ['Paxlovid'] });
    expect(c.some(x => x.stato === 'attenzione' && /dematerializzata/i.test(x.note))).toBe(true);
  });

  it('due righe di Paxlovid, una con quantita\' illeggibile → errore una confezione per ricetta', () => {
    const c = controlliFarmaci({ righe: [riga('Paxlovid', 'no', { confezioni: 1 }), riga('Paxlovid', 'no', { confezioni: null })], ricetta: { formato: 'dematerializzata' } }, { tipo: 'ssn', data: '01/12/2026', oggi });
    expect(c.some(x => x.stato === 'errore' && /una confezione/i.test(x.note))).toBe(true);
  });
});
