import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { integraFOFI, chiaveFofi, tutteVerificate, fofiVerificata } from '../fofi-match.js';

// Richiesta del 22/12/2026: dopo aver controllato la segnalazione FOFI il
// farmacista deve poter dire "verificata, non corrisponde". La verifica vale
// solo per gli avvisi FOFI a cui la ricetta rimandava: gli altri problemi
// restano, e "Sospetta falsa" scende ad "Attenzione", mai a "Valida".
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const corpo = nome => (html.match(new RegExp(`function ${nome}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`)) || [''])[0];

const rec16217 = { n: 16217, t: ['F'], tx: 'Dott. Mario Rossi, Depalgos' };
const recSp = { n: null, src: 'Ordine SP', d: '12/11/2026', k: '<abc@x>', t: ['F'], tx: 'ricetta falsa' };
const voci = [{ rec: rec16217, score: 3 }];
const base = (verdetto, extra = {}) => ({
  verdetto, punteggio: 90,
  controlli: [{ campo: 'Firma', stato: 'ok', note: '' }],
  azioni_richieste: ['Apporre timbro'], azioni_urgenti: [], ...extra,
});
const opz = verdettoPrima => ({ verdettoPrima, riferimenti: 'Circ. FOFI n. 16217', ora: '10:30' });

describe('chiaveFofi / tutteVerificate', () => {
  it('chiave per numero di circolare, o per Message-ID delle segnalazioni senza numero', () => {
    expect(chiaveFofi(rec16217)).toBe('n:16217');
    expect(chiaveFofi(recSp)).toBe('k:<abc@x>');
  });
  it('tutte verificate solo se ogni corrispondenza lo è (una nuova riapre l\'avviso)', () => {
    const ver = new Set(['n:16217']);
    expect(tutteVerificate(['n:16217'], ver)).toBe(true);
    expect(tutteVerificate(['n:16217', 'n:16220'], ver)).toBe(false);
    expect(tutteVerificate([], ver)).toBe(false);
  });
});

describe('fofiVerificata', () => {
  it('Gemini diceva VALIDA, era "Attenzione" solo per la FOFI: torna VALIDA', () => {
    const con = integraFOFI(base('VALIDA'), { voci, totale: 1 });
    expect(con.verdetto).toBe('ATTENZIONE');
    const r = fofiVerificata(con, opz('VALIDA'));
    expect(r.verdetto).toBe('VALIDA');
    const c = r.controlli.find(x => /FOFI/.test(x.campo));
    expect(c.stato).toBe('ok');
    expect(c.note).toMatch(/[Vv]erificata dal farmacista.*16217.*10:30/);
    expect(r.azioni_richieste.join(' ')).not.toMatch(/FOFI/);
    expect(r.azioni_richieste).toContain('Apporre timbro');
  });

  it('gli altri problemi restano: NON_VALIDA resta NON_VALIDA', () => {
    const con = integraFOFI(base('NON_VALIDA'), { voci, totale: 1 });
    expect(fofiVerificata(con, opz('NON_VALIDA')).verdetto).toBe('NON_VALIDA');
  });

  it('SOSPETTA_FALSA scende ad ATTENZIONE (mai VALIDA), con l\'invito a controllare gli altri elementi', () => {
    const con = integraFOFI(base('SOSPETTA_FALSA', { azioni_urgenti: ['Contattare il medico: corrispondenza FOFI'] }), { voci, totale: 1 });
    const r = fofiVerificata(con, opz('SOSPETTA_FALSA'));
    expect(r.verdetto).toBe('ATTENZIONE');
    expect(r.azioni_richieste.join(' ')).toMatch(/altri elementi/);
    expect(r.azioni_urgenti.join(' ')).not.toMatch(/FOFI/);
  });

  it('non modifica il risultato originale (serve per "Annulla")', () => {
    const con = integraFOFI(base('VALIDA'), { voci, totale: 1 });
    const copia = JSON.stringify(con);
    fofiVerificata(con, opz('VALIDA'));
    expect(JSON.stringify(con)).toBe(copia);
  });
});

describe('index.html: pulsante e stato della verifica', () => {
  it('il riquadro FOFI del risultato ha "Ho verificato: non corrisponde" e "Annulla"', () => {
    expect(html).toMatch(/onclick="verificaFofi\(\)"[^>]*>✓ Ho verificato: non corrisponde</);
    expect(html).toMatch(/onclick="annullaVerificaFofi\(\)"/);
  });
  it('il verdetto senza FOFI si salva prima di integraFOFI', () => {
    const a = corpo('analizza');
    expect(a.indexOf('verdettoPrima')).toBeGreaterThan(-1);
    expect(a.indexOf('verdettoPrima')).toBeLessThan(a.indexOf('integraFOFI('));
    expect(a).toMatch(/tutteVerificate\(fofiChiavi, fofiVerificate\)/); // correggi e riverifica
  });
  it('le chiavi coprono tutte le corrispondenze, non solo le prime 5', () => {
    expect(corpo('cercaFOFI')).toMatch(/cercaVoci\([^;]*FOFI_DB, Infinity\)/);
  });
  it('dopo la verifica la foto segue la regola degli esiti positivi', () => {
    expect(corpo('verificaFofi')).toMatch(/fotoDaLiberare/);
  });
  it('Nuova verifica (e quindi Clear) azzera le verifiche', () => {
    expect(corpo('nuovaVerifica')).toMatch(/fofiVerificate = new Set\(\)/);
  });
});

// Prova nel browser 22/12/2026: tornando al modulo l'avviso rosso restava quello
// disegnato prima della verifica (senza "Già verificate").
describe('avviso del modulo aggiornato dopo verifica e annullamento', () => {
  it('verificaFofi e annullaVerificaFofi ridisegnano l\'avviso (cercaFOFI)', () => {
    expect(corpo('verificaFofi')).toMatch(/cercaFOFI\(\)/);
    expect(corpo('annullaVerificaFofi')).toMatch(/cercaFOFI\(\)/);
  });
});

// Revisione 22/12/2026
describe('revisione: SOSPETTA_FALSA solo se la FOFI era nel prompt', () => {
  it('FOFI non nel prompt (analisi con la sola foto): SOSPETTA_FALSA resta, viene da altri segni', () => {
    const con = integraFOFI(base('SOSPETTA_FALSA'), { voci, totale: 1 });
    const r = fofiVerificata(con, { ...opz('SOSPETTA_FALSA'), fofiNelPrompt: false });
    expect(r.verdetto).toBe('SOSPETTA_FALSA');
    expect(r.controlli.find(x => /FOFI/.test(x.campo)).stato).toBe('ok');
  });
  it('FOFI nel prompt: scende ad ATTENZIONE', () => {
    const con = integraFOFI(base('SOSPETTA_FALSA'), { voci, totale: 1 });
    expect(fofiVerificata(con, { ...opz('SOSPETTA_FALSA'), fofiNelPrompt: true }).verdetto).toBe('ATTENZIONE');
  });
  it('analizza registra se il prompt conteneva la FOFI', () => {
    expect(corpo('analizza')).toMatch(/fofiNelPrompt/);
  });
});

describe('revisione: la verifica usa le corrispondenze fotografate a fine analisi', () => {
  it('fofiEsito salva chiavi, voci e totale; verifica e annullamento usano quelli', () => {
    expect(corpo('analizza')).toMatch(/fofiEsito = [^;]*chiavi: \[\.\.\.fofiChiavi\]/);
    expect(corpo('verificaFofi')).toMatch(/fofiEsito\.chiavi/);
    expect(corpo('verificaFofi')).not.toMatch(/fofiChiavi\.forEach/);
    expect(corpo('annullaVerificaFofi')).toMatch(/fofiEsito\.chiavi/);
    expect(corpo('opzioniVerificaFofi')).toMatch(/fofiEsito\.voci/);
  });
});

describe('revisione: fofi-match.js vecchio in cache non blocca l\'avviso FOFI', () => {
  it('le funzioni nuove si chiamano solo se esistono', () => {
    expect(corpo('cercaFOFI')).toMatch(/typeof chiaveFofi === 'function'/);
    expect(html).toMatch(/function fofiGiaVerificate\([^)]*\) \{[\s\S]*?typeof tutteVerificate === 'function'/);
    expect(corpo('cercaFOFI')).not.toMatch(/tutteVerificate\(/);
  });
});
