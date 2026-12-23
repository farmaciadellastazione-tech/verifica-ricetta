import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// Ricetta SSN ripetibile per pazienti cronici: art. 62 L. 182/2025 (in vigore dal
// 18/12/2025, 12 mesi, consegne da 30 giorni) non ancora applicabile, manca il decreto
// attuativo (circ. FF.Lig 0172/2025). La vecchia regola "6 mesi, 11 erogazioni" non ha
// fonte. Scelta dell'utente del 23/12/2026: finche' non e' applicata, non considerarla.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const { farmaciAdempimenti, farmaciRicetta, farmaciClasse } = globalThis;

describe('ricetta SSN ripetibile per cronici: non considerata', () => {
  it('prompt: niente "ripetibile per pazienti cronici" ne\' "ripetibile cronici" nelle regole di validita\'', () => {
    const righe = html.split('\n').filter(r => !/^- Nota 99\b/.test(r));
    expect(righe.filter(r => /ripetibile (per pazienti )?cronici/i.test(r))).toEqual([]);
  });
  it('Che ricetta serve?: la validita\' SSN non cita i cronici', () => {
    const esito = { ricetta: farmaciRicetta(['RR']), regimi: [{ codice: 'RR' }], classe: farmaciClasse('A'), pt: false, stupefacente: null, dpc: null };
    const t = farmaciAdempimenti(esito).map(a => a.testo).join('\n');
    expect(t).toMatch(/Su ricetta SSN: vale 30 giorni/);
    expect(t).not.toMatch(/cronici/);
  });
});
