import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// Confronto col gestionale UFI del 23/12/2026, Xarelto 20 mg: "RICETTA RIPETIBILE IN
// FIBRILLAZIONE ATRIALE NON VALVOLARE / RIPETIBILE LIMITATIVA IN ALTRE INDICAZIONI".
// AIFA da' RR + RRL: la limitazione (art. 93) vale solo per alcune indicazioni, non va
// detto che il prescrittore debba essere sempre lo specialista.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const { farmaciAdempimenti, farmaciRicetta, farmaciClasse } = globalThis;
const esito = codici => ({ ricetta: farmaciRicetta(codici), regimi: codici.map(codice => ({ codice })), classe: farmaciClasse('A'), pt: false, stupefacente: null, dpc: null });
const trova = (aa, re) => aa.find(a => re.test(a.testo));

describe('regime doppio RR + RRL', () => {
  it('spiega che la limitazione vale solo per alcune indicazioni', () => {
    const r = trova(farmaciAdempimenti(esito(['RR', 'RRL'])), /prescrittore/);
    expect(r.testo).toMatch(/[Rr]egime doppio/);
    expect(r.testo).toMatch(/qualsiasi medico/);
    expect(r.testo).toMatch(/indicazion/);
    expect(r.fonte).toMatch(/art\. 93/);
  });
  it('anche RNR + RNRL', () => {
    expect(trova(farmaciAdempimenti(esito(['RNR', 'RNRL'])), /specialista o il centro/).testo).toMatch(/[Rr]egime doppio/);
  });
  it('solo RRL: resta la verifica dello specialista, senza "regime doppio"', () => {
    const r = trova(farmaciAdempimenti(esito(['RRL'])), /prescrittore/);
    expect(r.testo).toMatch(/specialista o il centro/);
    expect(r.testo).not.toMatch(/[Rr]egime doppio/);
  });
  it('prompt: la regola delle limitative cita il regime doppio (es. Xarelto nella FANV)', () => {
    const riga = html.split('\n').find(r => r.startsWith('- RICETTE LIMITATIVE (RRL/RNRL'));
    expect(riga).toMatch(/regime doppio/i);
    expect(riga).toMatch(/Xarelto/);
  });
});
