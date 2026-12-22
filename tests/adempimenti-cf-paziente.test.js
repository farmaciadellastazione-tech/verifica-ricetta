import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// 22/12/2026, regole dell'utente sul paziente (stesse in "Che ricetta serve?" e
// nel prompt della verifica): ricetta bianca = nome e cognome OPPURE CF; SSN = CF
// obbligatorio; ricalco = cognome e nome (art. 43 DPR 309/90) e il CF solo se la
// ricetta e' a carico del SSN ("non obbligatorio a ricalco solo se non e' mutuabile").
const { farmaciAdempimenti, farmaciRicetta, farmaciClasse, farmaciSezioneStupefacenti } = globalThis;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

const esito = (codici, classe, stupefacente = null) => ({
  ricetta: farmaciRicetta(codici), regimi: codici.map(codice => ({ codice })), classe: farmaciClasse(classe),
  pt: false, stupefacente, dpc: null,
});
const trova = (aa, re) => aa.find(a => re.test(a.testo));

describe('Che ricetta serve? — codice fiscale del paziente', () => {
  it('classe A: su ricetta SSN il codice fiscale del paziente è obbligatorio', () => {
    const c = trova(farmaciAdempimenti(esito(['RR'], 'A')), /codice fiscale del paziente/);
    expect(c && c.testo).toMatch(/^Su ricetta SSN: .*codice fiscale del paziente.*obbligatorio/);
    expect(c.tipo).toBe('ssn');
  });

  it('classe C: nessun obbligo SSN sul codice fiscale', () => {
    expect(trova(farmaciAdempimenti(esito(['RR'], 'C')), /^Su ricetta SSN: .*codice fiscale/)).toBeUndefined();
  });

  it('ricalco (sez. A): cognome e nome; codice fiscale solo se a carico del SSN', () => {
    const s = farmaciSezioneStupefacenti(['METILFENIDATO CLORIDRATO'], ['RMR']);
    const t = trova(farmaciAdempimenti(esito(['RMR'], 'A', s)), /ricalco/).testo;
    expect(t).toMatch(/cognome e nome del paziente/);
    expect(t).toMatch(/codice fiscale[^.]*(SSN|mutuabile)/);
  });
});

describe('prompt — codice fiscale sul ricalco solo se non mutuabile', () => {
  const regola = (html.match(/PAZIENTE: NOME E COGNOME OPPURE CODICE FISCALE[^\n]*/) || [''])[0];
  it('ricalco a carico del SSN: codice fiscale obbligatorio; non mutuabile: no', () => {
    expect(regola).toMatch(/ricalco[^.]*a carico del SSN[^.]*codice fiscale[^.]*obbligatorio/);
    expect(regola).not.toMatch(/ricalco sono obbligatori cognome e nome del paziente \(art\. 43 DPR 309\/90\), il codice fiscale no\./);
  });
});

// Revisione 22/12/2026: la checklist del ricalco deve dire la stessa cosa.
describe('prompt — voce 4 dei requisiti del ricalco', () => {
  it('cognome e nome; codice fiscale obbligatorio se a carico del SSN', () => {
    const voce4 = (html.match(/\n4\. Cognome e nome del PAZIENTE[^\n]*/) || [''])[0];
    expect(voce4).toMatch(/codice fiscale[^\n]*a carico del SSN/);
  });
});
