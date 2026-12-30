import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Circ. Federfarma SP 280/2026: il flunitrazepam (Roipnol) è in Tabella dei
// medicinali sez. A e va a registro. Banca dati AIFA (30/12/2026): Roipnol 1 mg
// compresse, AIC 023328077, regime RMR, classe C. È l'unica benzodiazepina orale
// a ricalco: il prompt metteva tutte le orali in sez. E (ricetta ripetibile).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const righe = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n');
const conFlu = r => /flunitrazepam/i.test(r) && /Roipnol/i.test(r);

describe('prompt — flunitrazepam (Roipnol) in sez. A, a ricalco', () => {
  it('ha una regola propria: ricalco, registro, documento, conservazione', () => {
    const r = righe.find(x => /^- FLUNITRAZEPAM/.test(x));
    expect(r).toBeDefined();
    expect(r).toMatch(/Roipnol/);
    expect(r).toMatch(/SEZ\. A/);
    expect(r).toMatch(/RICALCO/);
    expect(r).toMatch(/registro entrata\/uscita/);
    expect(r).toMatch(/documento ritirante/);
    expect(r).toMatch(/2 anni/);
    expect(r).toMatch(/"errore"/);
  });

  it('ogni definizione della sez. E per le benzo orali lo esclude', () => {
    const defs = righe.filter(r => /^\s*- RR benzo orali Sez\. E \(|^\s*\* Sezione E = RR/.test(r));
    expect(defs.length).toBeGreaterThanOrEqual(4);
    for (const r of defs) expect(r).toMatch(/ECCEZIONE: flunitrazepam \(Roipnol\)/);
  });

  it('ogni elenco di sez. A che cita il metilfenidato cita anche il flunitrazepam', () => {
    const elenchi = righe.filter(r => /Ritalin/.test(r) && /Concerta/.test(r) && !/^- METILFENIDATO/.test(r));
    expect(elenchi.length).toBeGreaterThanOrEqual(6);
    for (const r of elenchi) expect(conFlu(r), r.slice(0, 120)).toBe(true);
  });
});
