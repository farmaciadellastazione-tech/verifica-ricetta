import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Prova in farmacia del 02/01/2027: "Pronto: scansiona ora" senza un comando per
// farlo. Il pulsante apre il collegamento scansiona-ricetta:, registrato in
// Windows sul PC, che avvia la HP e salva il JPG nella cartella.
const HTML = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../index.html'), 'utf8').replace(/\r\n/g, '\n');
const corpo = nome => (HTML.match(new RegExp(`function ${nome}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`)) || [''])[0];

describe('pulsante "Scansiona ora"', () => {
  it('sta nel riquadro dello scanner e parte nascosto', () => {
    const box = HTML.slice(HTML.indexOf('id="scanner-stato"'), HTML.indexOf('id="img-thumbs"'));
    expect(box).toMatch(/<button[^>]*id="scanner-avvia"[^>]*onclick="avviaScansione\(\)"[^>]*style="display:none;"[^>]*>[^<]*Scansiona ora/);
  });
  it('si vede solo mentre l\'app è in ascolto', () => {
    expect(corpo('aggiornaBtnScanner')).toMatch(/scanner-avvia'\)\.style\.display = attivo \? '' : 'none'/);
  });
  it('avvia la HP solo con l\'ascolto già pronto, senza passare dati', () => {
    const c = corpo('avviaScansione');
    expect(c).toMatch(/!scanSessione \|\| !scanSessione\.stato\) return/);
    expect(c).toMatch(/location\.href = 'scansiona-ricetta:avvia'/);
  });
  it('un doppio clic non avvia due scansioni', () => {
    expect(corpo('avviaScansione')).toMatch(/disabled = true/);
  });
});
