import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { costruisciDb, leggiCsv, confrontaDb, stessiDati, calo, rapporto } from '../tools/build-veterinari-db.mjs';

const TESTA = 'medicinale_veterinario;codice_aic;codice_gtin;descrizione_confezione;principio_attivo;specie;atc_vet;ragione_sociale;modalita_prescrizione;data_inizio_commercializzazione;data_fine_commercializzazione;informazioni_aggiuntive';
const r = (nome, aic, mod = 'Ricetta ripetibile', info = '-', atc = 'QL01XE-X') => `${nome};${aic};0;1 CPR;x - 1 MG;CANI - CANI;${atc};D;${mod};-;-;${info}`;
const db = (righe, aggiornato = '01/01/2027') => costruisciDb(leggiCsv([TESTA, ...righe].join('\n')), { aggiornato });
const A = db([r('ALFA', '104000001'), r('BETA', '104000002'), r('GAMMA', '104000003')]);
const B = db([r('ALFA', '104000001', 'Ricetta non ripetibile'), r('GAMMA', '104000003', 'Ricetta ripetibile', 'Sezione C del D.P.R. n. 309/90'), r('DELTA @tizio `x`', '104000004')], '08/01/2027');

describe('confronto tra due versioni del prontuario', () => {
  it('se cambia solo la data non c\'è nulla da proporre', () => {
    expect(stessiDati(A, { ...A, aggiornato: '09/01/2027' })).toBe(true);
    expect(stessiDati(A, B)).toBe(false);
  });
  it('trova nuovi, tolti e cambi che contano per il farmacista', () => {
    const c = confrontaDb(A, B);
    expect(c.nuovi.map(x => x.aic)).toEqual(['104000004']);
    expect(c.tolti.map(x => x.nome)).toEqual(['BETA']);
    expect(c.cambiati.map(x => x.nome)).toEqual(['ALFA', 'GAMMA']);
    expect(c.cambiati[0].cosa).toMatch(/ripetibile → .*non ripetibile/i);
  });
  it('rapporto leggibile, senza menzioni né codice dai dati esterni', () => {
    const t = rapporto(A, B);
    expect(t).toMatch(/08\/01\/2027/);
    expect(t).toMatch(/BETA/);
    expect(t).not.toMatch(/@|`/);
  });
  it('calo anomalo di confezioni', () => {
    expect(calo(A, A)).toBe(0);
    expect(calo(A, db([r('ALFA', '104000001')]))).toBeCloseTo(2 / 3);
  });
});

describe('workflow veterinari-update.yml', () => {
  const wf = readFileSync(new URL('../.github/workflows/veterinari-update.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  it('settimanale (solo lunedì), più tentativi, niente minuti tondi', () => {
    const [, min, ore, giorno] = wf.match(/- cron: '(\d+) (\S+) \* \* (\S+)'/);
    expect(giorno).toBe('1');
    expect(ore).toMatch(/\//);
    expect(['0', '30']).not.toContain(min);
    expect(wf).toMatch(/cancel-in-progress: false/);
  });
  it('nessun merge automatico e mai su main', () => {
    expect(wf).not.toMatch(/\/merges?\b|gh pr merge/);
    expect(wf).not.toMatch(/HEAD:main|base:"main"/);
    expect(wf).toMatch(/base:"dev"/);
  });
  it('la PR tocca solo veterinari-db.json; il bump dopo il merge', () => {
    expect(wf.split('\n').filter(l => /^\s*git add /.test(l)).map(l => l.trim())).toEqual(['git add veterinari-db.json']);
    expect(wf).toMatch(/node tools\/bump-build\.mjs\s+git commit -qam/);
  });
  it('nessun secret oltre al token di GitHub', () => { expect(wf).not.toMatch(/secrets\./); });
});

describe('dalla revisione del codice', () => {
  const wf = readFileSync(new URL('../.github/workflows/veterinari-update.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  it('righe in altro ordine: nessuna novità', () => {
    expect(stessiDati(A, db([r('GAMMA', '104000003'), r('BETA', '104000002'), r('ALFA', '104000001')]))).toBe(true);
  });
  it('cambio di principio attivo: nel rapporto', () => {
    const X = db([r('ALFA', '104000001').replace('x - 1 MG', 'amoxicillina - 1 MG'), r('BETA', '104000002'), r('GAMMA', '104000003')]);
    expect(rapporto(A, X)).toMatch(/ALFA — principio attivo: x - 1 MG → amoxicillina/);
  });
  it('cambi solo di descrizione o commercio: almeno il numero', () => {
    const X = db([r('ALFA', '104000001').replace('1 CPR', '2 CPR'), r('BETA', '104000002'), r('GAMMA', '104000003')]);
    expect(stessiDati(A, X)).toBe(false);
    expect(rapporto(A, X)).toMatch(/Altre modifiche[^\n]*: 1/);
  });
  it('note lunghe: si leggono il valore nuovo e l\'ATC; nessun cambio nascosto', () => {
    const lunga = 'nota '.repeat(50);
    const tante = (info, atc) => db(Array.from({ length: 60 }, (_, i) => r('N' + i, String(104000100 + i), 'Ricetta ripetibile', info, atc)));
    const t = rapporto(tante(lunga + 'Sezione A', 'QL01XE-X'), tante(lunga + 'Sezione D', 'QJ01CA-X'));
    expect(t).toMatch(/Sezione D/);
    expect(t).toMatch(/QJ01CA/);
    expect(t).toMatch(/N59/);
    expect(t).not.toMatch(/e altri/);
  });
  it('workflow: correzioni a mano salve, PR superata chiusa, testo aggiornato prima dei dati', () => {
    expect(wf).toMatch(/git log[^\n]*--format=%an[^\n]*origin\/dev\.\.origin\/\$BRANCH/);
    expect(wf).toMatch(/"\$code" -eq 4/);
    expect(wf).toMatch(/state:"closed"/);
    expect(wf.indexOf('-X PATCH')).toBeGreaterThan(0);
    expect(wf.lastIndexOf('{body:$body}')).toBeLessThan(wf.indexOf('git push -f origin'));
    expect(wf).toMatch(/GITHUB_STEP_SUMMARY/);
  });
});
