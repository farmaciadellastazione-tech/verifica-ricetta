import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Confronto col gestionale UFI del 23/12/2026: Contramal fiale = ricalco, TABELLA
// MEDICINALI SEZ. A (DL 36/2014 conv. L. 79/2014); compresse = RNR, sez. D.
// Art. 14 c. 1 lett. h) n. 3-bis DPR 309/90: l'allegato III-bis va in sez. D solo
// per le forme diverse da quella parenterale -> le fiale vanno a registro.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

describe('prompt — tramadolo fiale in sez. A (registro)', () => {
  it('ogni elenco di sez. A da registro cita le fiale di tramadolo', () => {
    const righe = html.split('\n').filter(r => /REGISTR\w* entrata\/uscita stupefacenti: SOLO se la sostanza e' in SEZ\. A/i.test(r));
    expect(righe.length).toBeGreaterThanOrEqual(2);
    for (const r of righe) expect(r).toMatch(/tramadolo[^.]*fiale|Contramal fiale/i);
  });
});
