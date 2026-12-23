import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';
import '../controlli-ricetta.js';

// Problemi trovati dalla revisione del codice del 23/12/2026, prima del merge.
const { farmaciAdempimenti, farmaciRicetta, farmaciClasse, farmaciSezioneStupefacenti, farmaciEsitoConfezione, controlliConfezioni } = globalThis;
const esito = (principi, codici, classe = 'A', forma = '') => ({
  ricetta: farmaciRicetta(codici), regimi: codici.map(codice => ({ codice })), classe: farmaciClasse(classe),
  pt: false, stupefacente: farmaciSezioneStupefacenti(principi, codici, forma), dpc: null,
});
const testi = aa => aa.map(a => a.testo).join('\n');

describe('dose degli oppioidi con un altro principio attivo', () => {
  it('diidrocodeina + pentetrazolo (Cardiazol Paracodina): la dose non si attribuisce, decide la dose', () => {
    expect(farmaciSezioneStupefacenti(['DIIDROCODEINA TIOCIANATO', 'PENTETRAZOLO'], ['RNR'], '10.25 mg/ml + 100 mg/ml GOCCE ORALI').documento).toBeNull();
  });
  it('Tachidol (paracetamolo + codeina) resta prima del 2009', () => {
    expect(farmaciSezioneStupefacenti(['PARACETAMOLO', 'CODEINA FOSFATO EMIIDRATO'], ['RNR'], '500 mg/30 mg COMPRESSA').documento).toBe(false);
  });
  it('Targin 20/10 (ossicodone + naloxone) resta dopo il 2009', () => {
    expect(farmaciSezioneStupefacenti(['OSSICODONE CLORIDRATO', 'NALOXONE CLORIDRATO DIIDRATO'], ['RNR'], '20 mg/10 mg COMPRESSA A RILASCIO PROLUNGATO').documento).toBe(true);
  });
});

describe('TDL01: solo terapia del dolore', () => {
  it('buprenorfina a ricalco (Subutex): la ricetta SSN con TDL01 vale solo per il dolore, non per le dipendenze', () => {
    const t = testi(farmaciAdempimenti(esito(['BUPRENORFINA CLORIDRATO'], ['RMR'])));
    expect(t).toMatch(/TDL01[^\n]*non per il trattamento delle dipendenze|non per il trattamento delle dipendenze[^\n]*TDL01/);
  });
});

describe('righe "Su ricetta SSN" solo per la classe A', () => {
  it('sez. D allegato III-bis in classe C: niente riga SSN dei 30 giorni', () => {
    const t = testi(farmaciAdempimenti(esito(['TRAMADOLO CLORIDRATO'], ['RNR'], 'C')));
    expect(t).not.toMatch(/Su ricetta SSN: fino a 2 medicinali/);
  });
  it('in classe A la riga resta', () => {
    expect(testi(farmaciAdempimenti(esito(['TRAMADOLO CLORIDRATO'], ['RNR'], 'A')))).toMatch(/Su ricetta SSN: fino a 2 medicinali/);
  });
});

describe('isotretinoina: solo le forme orali seguono il programma', () => {
  const t = forma => testi(farmaciAdempimenti(farmaciEsitoConfezione(
    { aic: '000000000', descrizione: 'X', regimi: ['RR'], classe: 'C', pt: false },
    { nome: 'X', forma, formaFarmaceutica: '', principi: ['ISOTRETINOINA'] }, null)));
  it('lozione o soluzione cutanea: niente 7 giorni', () => {
    expect(t('0.05% LOZIONE')).not.toMatch(/7 giorni/);
    expect(t('0.05% SOLUZIONE')).not.toMatch(/7 giorni/);
  });
  it('capsula molle di gelatina: 7 giorni', () => {
    const conf = { aic: '000000000', descrizione: 'X', regimi: ['RNR'], classe: 'A', pt: false };
    const pr = { nome: 'X', forma: '20 mg CAPSULA MOLLE DI GELATINA', formaFarmaceutica: '', principi: ['ISOTRETINOINA'] };
    expect(testi(farmaciAdempimenti(farmaciEsitoConfezione(conf, pr, null)))).toMatch(/7 giorni/);
  });
});

describe('confezioni con TDL01 (circ. FF.Lig 0079/2026)', () => {
  it('su ricetta SSN: massimo 6 e comunque entro i 30 giorni di terapia', () => {
    const c = controlliConfezioni({ righe: [{ farmaco: 'Oxycontin', confezioni: 7 }], esenzione: 'TDL01' });
    expect(c[0].note).toMatch(/6/);
    expect(c[0].note).not.toMatch(/30 giorni di terapia solo su ricettario a ricalco/);
    expect(c[0].note).toMatch(/entro i 30 giorni di terapia/);
  });
});

// Seconda revisione del 23/12/2026 (build 197).
describe('revisione build 197', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  it('prompt: la vecchia riga sull\'alprostadil non chiede più la dichiarazione per tutti', () => {
    const r = html.split('\n').find(l => l.startsWith('- Alprostadil (Caverject, Viridal)')) || '';
    expect(r).toMatch(/dichiar/);
    expect(r).toMatch(/solo[^.]*flaconcino/);
  });
  it('Che ricetta serve?: un alprostadil iniettabile che non è Caverject non riceve la dichiarazione', () => {
    const conf = { aic: '000000000', descrizione: '1 FLACONE + 1 SIRINGA', regimi: ['RNR'], classe: 'C', pt: false };
    const pr = { nome: 'ALPROSTADIL GENERICO', forma: '20 mcg POLVERE E SOLVENTE PER SOLUZIONE INIETTABILE', formaFarmaceutica: '', principi: ['ALPROSTADIL'] };
    expect(testi(farmaciAdempimenti(farmaciEsitoConfezione(conf, pr, null)))).not.toMatch(/dichiarare di aver fornito/);
  });
  it('prompt: il regime per confezione scatta solo per contraccettivi e terapie a cicli', () => {
    const r = html.split('\n').find(l => /REGIME PER CONFEZIONE/.test(l)) || '';
    expect(r).toMatch(/Su ricetta BIANCA di un contraccettivo orale o di una terapia a cicli/);
    expect(r).not.toMatch(/oppure la confezione o la quantita' non si leggono con certezza/);
  });
});
