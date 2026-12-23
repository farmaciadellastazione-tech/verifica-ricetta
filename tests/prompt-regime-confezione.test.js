import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Sibilla (dienogest/etinilestradiolo, 23/12/2026): AIFA da' RR alla confezione da 21
// compresse e RNR a quella da 3x21; la scheda UFI della confezione grande e' quella della
// non ripetibile (30 giorni, ritiro, 6 mesi). La verifica non ha i dati AIFA della
// confezione: il prompt deve sapere che il regime puo' cambiare con la confezione.
// Scelta dell'utente del 23/12/2026.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const riga = html.split('\n').find(r => /REGIME PER CONFEZIONE/.test(r)) || '';

describe('prompt: regime che cambia con la confezione', () => {
  it('regola presente, con l\'esempio Sibilla 21 (RR) e 3x21 (RNR)', () => {
    expect(riga).toMatch(/Sibilla/);
    expect(riga).toMatch(/RR/);
    expect(riga).toMatch(/RNR/);
  });
  it('confezione multipla o quantita\' incerta su ricetta bianca: "attenzione", con ritiro, 30 giorni e 6 mesi', () => {
    expect(riga).toMatch(/"attenzione"/);
    expect(riga).toMatch(/ritirare la ricetta/);
    expect(riga).toMatch(/30 giorni/);
    expect(riga).toMatch(/6 mesi/);
  });
  it('mai "errore" solo per questo', () => {
    expect(riga).toMatch(/MAI "errore"/);
  });
});
