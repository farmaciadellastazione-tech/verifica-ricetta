import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../veterinari-core.js';
import { leggiCsv, costruisciDb } from '../tools/build-veterinari-db.mjs';

// Fonti: vademecum Federfarma "Farmaci veterinari" dic. 2025 (circ. 251/2025),
// D.Lgs. 218/2023, Reg. UE 2019/6, dataset "Farmaci veterinari" del Ministero.
const { vetScadenza, vetAntimicrobico, vetCerca, vetTrovaRiga, vetSezione, vetAdempimenti, vetScadenzaFarmaco, controlliVeterinari, promptVeterinario } = globalThis;
const TESTA = 'medicinale_veterinario;codice_aic;codice_gtin;descrizione_confezione;principio_attivo;specie;atc_vet;ragione_sociale;modalita_prescrizione;data_inizio_commercializzazione;data_fine_commercializzazione;informazioni_aggiuntive';
const CSV = [TESTA,
  'SYNULOX;104000001;0;50 MG - 10 COMPRESSE;amoxicillina triidrato - 50 MG|potassio clavulanato - 12,5 MG;CANI - CANI - N/A|GATTI - GATTI - N/A;QJ01CR02-AMOXICILLIN;ZOETIS;Ricetta ripetibile;-;-;-',
  'AMOXI VET;104000009;0;100 MG;amoxicillina - 100 MG;CANI - CANI - N/A;QJ01CA04-AMOXICILLIN;X;Ricetta non ripetibile;-;-;-',
  'APOQUEL;104000002;0;"3,6 MG; 20 COMPRESSE";OCLACITINIB - 3.6 MG;CANI - CANI - N/A;QL01XE-X;ZOETIS;Ricetta ripetibile;-;-;-',
  'APOQUEL;104000003;0;16 MG - 20 COMPRESSE;OCLACITINIB - 3.6 MG;CANI - CANI - N/A;QL01XE-X;ZOETIS;Ricetta ripetibile;-;01/01/2020;-',
  'SOLIPHEN;104000004;0;60 MG;Fenobarbitale - 60 MG;CANI - CANI - N/A;QN03AA02-X;DOMES;Ricetta non ripetibile;-;-;Tabella dei medicinali Â Sezione C del D.P.R. n. 309/90',
  'SYNTHADON;104000005;0;10 ML;METADONE CLORIDRATO - ND;CANI - CANI - N/A;QN02AC90-X;P;Ricetta speciale stupefacente;-;-;Tabella dei medicinali - Sezione A del D.P.R. n. 309/90. La somministrazione e detenzione del medicinale deve essere effettuata esclusivamente dal medico veterinario',
  'FRONTLINE;104000006;0;PIPETTE;fipronil - 50 MG;CANI - CANI - N/A;QP53AX15-X;B;Senza obbligo di prescrizione;-;-;-',
].join('\r\n');
const db = costruisciDb(leggiCsv(CSV), { aggiornato: '02/01/2027' });
const oggi = new Date(2027, 0, 20, 15, 0);
const ctrl = (righe, { data = '18/01/2027', stato = 'da-spedire', ricetta = {} } = {}) =>
  controlliVeterinari({ righe, ricetta }, { db, data, stato, oggi });
const di = (cc, re) => cc.find(c => re.test(c.campo));

describe('dati del Ministero', () => {
  it('legge campi tra virgolette e raggruppa le confezioni uguali', () => {
    expect(vetCerca('apoquel', db).prodotti).toHaveLength(1);
    const [p] = vetCerca('apoquel', db).prodotti;
    expect(p.confezioni.map(c => c.aic)).toEqual(['104000002', '104000003']);
    expect(p.confezioni[0].descrizione).toBe('3,6 MG; 20 COMPRESSE');
    expect(p.confezioni[1].cessata).toBe('01/01/2020');
  });
  it('rifiuta un file con colonne diverse', () => {
    expect(() => costruisciDb(leggiCsv('a;b\n1;2'), {})).toThrow(/colonne/i);
  });
  it('cerca per nome, principio attivo e AIC', () => {
    expect(vetCerca('fenobarbitale', db).prodotti[0].nome).toBe('SOLIPHEN');
    expect(vetCerca('104000001', db).prodotti[0].nome).toBe('SYNULOX');
    expect(vetCerca('nonesiste', db).prodotti).toEqual([]);
  });
});

describe('validità (giorno di emissione compreso)', () => {
  const g = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
  it('5 giorni, 30 giorni, 6 mesi', () => {
    expect(g(vetScadenza('18/01/2027', '5g').ultimo)).toBe('2027-1-22');
    expect(g(vetScadenza('2027-01-18', '30g').ultimo)).toBe('2027-2-16');
    expect(g(vetScadenza('31/08/2026', '6m').ultimo)).toBe('2027-2-27');
    expect(vetScadenza('boh', '5g')).toBeNull();
    expect(vetScadenza('31/02/2027', '5g')).toBeNull();
  });
  it('antimicrobico dal codice ATC; gli altri antinfettivi sono da verificare', () => {
    expect(vetAntimicrobico('QJ01CR02')).toBe('si');
    expect(vetAntimicrobico('QJ51RC22')).toBe('si');
    expect(vetAntimicrobico('QS02AA30')).toBe('verificare');
    expect(vetAntimicrobico('QI01AA23')).toBe('no');
  });
  it('un antimicrobico ripetibile vale comunque 5 giorni', () => {
    const c = ctrl([{ farmaco: 'Synulox 50 mg' }], { data: '10/01/2027' });
    expect(di(c, /Validità/)).toMatchObject({ stato: 'errore', bloccante: true });
    expect(di(c, /Validità/).note).toMatch(/5 giorni/);
  });
  it('ripetibile non antimicrobico: 6 mesi', () => {
    expect(di(ctrl([{ farmaco: 'APOQUEL' }], { data: '10/10/2026' }), /Validità/)).toMatchObject({ stato: 'info' });
    expect(di(ctrl([{ farmaco: 'APOQUEL' }], { data: '10/05/2026' }), /Validità/)).toMatchObject({ stato: 'errore' });
  });
  it('sul giorno di confine non decide: verificare su Vetinfo', () => {
    const v = di(ctrl([{ farmaco: 'Synulox' }], { data: '15/01/2027' }), /Validità/);
    expect(v.stato).toBe('attenzione');
    expect(v.bloccante).toBeUndefined();
    expect(v.note).toMatch(/Vetinfo/);
  });
  it('già spedita: niente confronto con oggi', () => {
    expect(di(ctrl([{ farmaco: 'Synulox' }], { data: '10/01/2027', stato: 'gia-spedita' }), /Validità/).stato).toBe('info');
  });
  it('data futura o non letta: da verificare, mai bloccante', () => {
    expect(di(ctrl([{ farmaco: 'Synulox' }], { data: '' }), /Validità/).stato).toBe('attenzione');
    expect(di(ctrl([{ farmaco: 'Synulox' }], { data: '25/01/2027' }), /Validità/).stato).toBe('attenzione');
  });
});

describe('farmaco non presente tra i veterinari (umano in deroga)', () => {
  it('30 giorni, non bloccante', () => {
    const v = di(ctrl([{ farmaco: 'Lasix', principio_attivo: 'furosemide' }], { data: '01/11/2026' }), /Validità/);
    expect(v).toMatchObject({ stato: 'attenzione' });
    expect(v.bloccante).toBeUndefined();
    expect(v.note).toMatch(/30 giorni/);
  });
  it('antimicrobico riconosciuto dal principio attivo: 5 giorni', () => {
    expect(di(ctrl([{ farmaco: 'Zimox', principio_attivo: 'amoxicillina' }], { data: '10/01/2027' }), /Validità/).note).toMatch(/5 giorni/);
  });
  it('un AIC non trovato non fa scegliere un farmaco con nome diverso', () => {
    expect(vetTrovaRiga({ farmaco: 'Lasix', aic: '023993013' }, db)).toBeNull();
  });
});

describe('stupefacenti, riservati, specie, formato', () => {
  it('sezione dai dati ufficiali', () => {
    expect(vetSezione({ info: 'x', modalita: 'Ricetta speciale stupefacente', principi: '' })).toBe('A');
    expect(vetSezione(vetCerca('soliphen', db).prodotti[0])).toBe('C');
    expect(vetSezione(vetCerca('frontline', db).prodotti[0])).toBe('');
  });
  it('sez. A con REV per il proprietario: da verificare; per scorta no', () => {
    expect(di(ctrl([{ farmaco: 'Synthadon' }], { ricetta: { formato: 'rev' } }), /Sez\. A/).stato).toBe('attenzione');
    expect(di(ctrl([{ farmaco: 'Synthadon' }], { ricetta: { formato: 'rev', scopo: 'scorta' } }), /Sez\. A/).stato).toBe('info');
  });
  it('sez. C: registro di carico e scarico', () => {
    expect(di(ctrl([{ farmaco: 'Soliphen' }]), /Sez\. C/).note).toMatch(/registro/i);
  });
  it('riservato al veterinario: non al proprietario', () => {
    expect(di(ctrl([{ farmaco: 'Synthadon' }]), /Riservato/).stato).toBe('attenzione');
  });
  it('specie diversa: uso in deroga, solo informazione', () => {
    const c = di(ctrl([{ farmaco: 'Soliphen' }], { ricetta: { specie: 'gatto' } }), /Specie/);
    expect(c.stato).toBe('info');
    expect(c.note).toMatch(/deroga/);
    expect(di(ctrl([{ farmaco: 'Soliphen' }], { ricetta: { specie: 'cane meticcio' } }), /Specie/)).toBeUndefined();
  });
  it('cartacea per un farmaco non in sez. A: solo in emergenza', () => {
    expect(di(ctrl([{ farmaco: 'Apoquel' }], { ricetta: { formato: 'cartacea' } }), /Formato/).stato).toBe('attenzione');
  });
  it('senza obbligo: nessun controllo di scadenza', () => {
    const c = ctrl([{ farmaco: 'Frontline' }], { data: '01/01/2020' });
    expect(di(c, /Validità/)).toBeUndefined();
    expect(c.some(x => /non richiede ricetta/i.test(x.note))).toBe(true);
  });
  it('prontuario non caricato: lo dice, senza inventare', () => {
    const c = controlliVeterinari({ righe: [{ farmaco: 'Synulox' }] }, { db: null, data: '10/01/2027', stato: 'da-spedire', oggi });
    expect(c).toHaveLength(1);
    expect(c[0].stato).toBe('attenzione');
  });
  it('senza righe dalla foto usa il farmaco del modulo', () => {
    const c = controlliVeterinari({ righe: [] }, { db, data: '10/01/2027', stato: 'da-spedire', oggi, farmaciModulo: ['Synulox', 'Synulox'] });
    expect(c.filter(x => /Validità/.test(x.campo))).toHaveLength(1);
  });
});

describe('adempimenti (voce 3) e scadenza nel modulo', () => {
  const ad = n => vetAdempimenti(vetCerca(n, db).prodotti[0]).map(a => a.testo).join('\n');
  it('dicono le stesse validità della verifica', () => {
    expect(ad('synulox')).toMatch(/5 giorni/);
    expect(ad('synulox')).not.toMatch(/6 mesi/);
    expect(ad('apoquel')).toMatch(/6 mesi/);
    expect(ad('soliphen')).toMatch(/30 giorni[\s\S]*registro/);
  });
  it('registrazione su Vetinfo e sostituzione senza assenso; niente timbro o prezzo', () => {
    expect(ad('apoquel')).toMatch(/Vetinfo/);
    expect(ad('apoquel')).toMatch(/equivalente/);
    expect(ad('apoquel')).not.toMatch(/timbr|prezzo praticato/i);
  });
  it('sez. A: cartacea ministeriale, conservazione', () => { expect(ad('synthadon')).toMatch(/cartacea[\s\S]*2 anni/); });
  it('senza obbligo: nessuna ricetta', () => { expect(ad('frontline')).toMatch(/Nessuna ricetta/); });
  it('scadenza proposta solo se il farmaco è riconosciuto', () => {
    expect(vetScadenzaFarmaco('2027-01-18', 'synulox', db)).toBe('2027-01-22');
    expect(vetScadenzaFarmaco('2027-01-18', 'pippo', db)).toBe('');
    expect(vetScadenzaFarmaco('2027-01-18', '', db)).toBe('');
  });
});

describe('istruzioni a Gemini', () => {
  const pre = promptVeterinario({ isPre: true, requisiti: 'REQ' });
  it('norme attuali, niente regole umane', () => {
    expect(pre).toMatch(/218\/2023/);
    expect(pre).not.toMatch(/193\/2006/);
    expect(pre).not.toMatch(/NRBE|fustella SSN|Nota AIFA/);
    expect(pre).toContain('REQ');
  });
  it('REV: niente timbro, firma autografa o PIN nella risposta; scadenza al sistema', () => {
    expect(pre).toMatch(/NON segnalare[^.]*timbro/i);
    expect(pre).toMatch(/PIN[^.]*NON/);
    expect(pre).toMatch(/validita'[^.]*SISTEMA/i);
  });
  it('sostituzione: equivalente sì, analogo mai', () => {
    expect(pre).toMatch(/equivalente/);
    expect(pre).toMatch(/analogo/);
  });
  it('già spedita è diverso da da spedire', () => {
    expect(promptVeterinario({ isPre: false, requisiti: '' })).not.toBe(promptVeterinario({ isPre: true, requisiti: '' }));
  });
});

describe('raggruppamento per la voce 3', () => {
  it('unisce i dosaggi con le stesse regole e toglie la dose dal principio attivo', () => {
    const due = [vetCerca('apoquel', db).prodotti[0], { ...vetCerca('apoquel', db).prodotti[0], principi: 'OCLACITINIB - 16 MG', confezioni: [{ aic: '1', descrizione: 'x', cessata: '' }] }];
    const g = globalThis.vetRaggruppa(due);
    expect(g).toHaveLength(1);
    expect(g[0].sostanze).toBe('oclacitinib');
    expect(g[0].confezioni).toHaveLength(3);
  });
  it('non unisce regole diverse', () => {
    expect(globalThis.vetRaggruppa([...vetCerca('apoquel', db).prodotti, ...vetCerca('soliphen', db).prodotti])).toHaveLength(2);
  });
});
