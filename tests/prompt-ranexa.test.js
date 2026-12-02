import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Ranolazina (Ranexa): Det. AIFA 757/2022 (PT AIFA), Note ALiSa 21801 e 22442/2022,
// circ. FF.Lig 0032/2024 (lista di trasparenza). Verificato il 02/12/2026.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

function specialista() {
  const a = html.indexOf('FARMACI CHE RICHIEDONO SPECIALISTA');
  const b = html.indexOf('Su ricetta privata (bianca) NON serve PT', a);
  expect(a).toBeGreaterThan(-1);
  expect(b).toBeGreaterThan(a);
  return html.slice(a, b);
}

const riga = () => specialista().split('\n').find(r => /^- Ranolazina\b/i.test(r));

describe('prompt — ranolazina (Ranexa)', () => {
  it('riga nell\'elenco specialista/PT con la determina AIFA 757/2022', () => {
    expect(riga(), 'riga "- Ranolazina" assente').toBeTruthy();
    expect(riga()).toMatch(/Ranexa/);
    expect(riga()).toMatch(/757\/2022/);
  });

  it('chi compila il PT: ospedaliero, cardiologo, geriatra, internista SSN (Nota ALiSa 22442)', () => {
    const r = riga();
    expect(r).toMatch(/ospedalier/i);
    expect(r).toMatch(/cardiolog/i);
    expect(r).toMatch(/geriatr/i);
    expect(r).toMatch(/internist/i);
    expect(r).toMatch(/22442/);
  });

  it('validita\' PT: 3 mesi la prima prescrizione, poi 12 mesi', () => {
    expect(riga()).toMatch(/3 mesi[^\n]*12 mesi/);
  });

  it('prescrive anche il MMG sulla base del PT e la mancanza del PT in ricetta non va segnalata', () => {
    const r = riga();
    expect(r).toMatch(/MMG|medico di medicina generale/);
    expect(r).toMatch(/NON segnalare/);
  });

  it('canale convenzionata (non DPC) e lista di trasparenza', () => {
    const r = riga();
    expect(r).toMatch(/convenzionat/i);
    expect(r).toMatch(/lista di trasparenza/i);
  });
});
