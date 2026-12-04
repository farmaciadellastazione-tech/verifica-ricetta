import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Segnalazione dal banco del 04/12/2026: Nustendi (acido bempedoico + ezetimibe)
// con "Verificare presenza Nota AIFA 13". Sbagliato: Nilemdo e Nustendi sono
// A-PHT con Piano Terapeutico (Det. AIFA 20 e 21 del 13/01/2023, GU 22 del
// 27/01/2023), in DPC in Liguria dal 29/07/2024 (circ. FF.Lig 0083/2024).
// La DPC la decide il sistema sull'Elenco A regionale (dpc-core.js).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

const rigaNota13 = () => html.split('\n').find(r => /^- Nota 13:/.test(r));

describe('prompt — acido bempedoico (Nilemdo, Nustendi) non e\' in Nota 13', () => {
  it('la riga della Nota 13 esclude acido bempedoico, Nilemdo e Nustendi', () => {
    const r = rigaNota13();
    expect(r, 'riga "- Nota 13:" assente').toBeTruthy();
    expect(r).toMatch(/NON si applica[^\n]*acido bempedoico/i);
    expect(r).toMatch(/Nilemdo/);
    expect(r).toMatch(/Nustendi/);
  });

  it('elenco specialista/PT: acido bempedoico con PT AIFA, senza segnalare il PT mancante', () => {
    const r = html.split('\n').find(l => /^- Acido bempedoico\b/i.test(l));
    expect(r, 'riga "- Acido bempedoico" assente').toBeTruthy();
    expect(r).toMatch(/Piano Terapeutico/i);
    expect(r).toMatch(/20 e 21 del 13\/01\/2023/);
    expect(r).toMatch(/NON segnalare la mancanza del PT/);
    expect(r).toMatch(/NON chiedere la Nota 13/i);
  });
});

describe('prompt — DPC decisa dal sistema sull\'elenco regionale', () => {
  it('niente piu\' "indovina se e\' DPC": il controllo lo fa il sistema', () => {
    expect(html).not.toMatch(/Non conoscendo l'elenco regionale completo/);
    expect(html).not.toMatch(/tipico farmaco da PHT\/DPC/);
    const dpc = html.split('\n').find(r => /^- DPC \(DISTRIBUZIONE PER CONTO\)/.test(r));
    expect(dpc, 'riga "- DPC (DISTRIBUZIONE PER CONTO)" assente').toBeTruthy();
    expect(dpc).toMatch(/SISTEMA/);
    expect(dpc).toMatch(/NON aggiungere controlli/);
  });

  it('le righe riportano AIC e principio attivo', () => {
    expect(html).toMatch(/"aic": "codice AIC/);
    expect(html).toMatch(/"principio_attivo":/);
  });

  it('index.html carica dpc-core.js e dpc-liguria.js prima di controlli-ricetta.js', () => {
    const a = html.indexOf('<script src="dpc-core.js">');
    const b = html.indexOf('<script src="dpc-liguria.js">');
    const c = html.indexOf('<script src="controlli-ricetta.js">');
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  it('il service worker mette in cache i due file DPC', () => {
    const sw = readFileSync(resolve(ROOT, 'sw.js'), 'utf8');
    expect(sw).toMatch(/'\.\/dpc-core\.js'/);
    expect(sw).toMatch(/'\.\/dpc-liguria\.js'/);
  });
});
