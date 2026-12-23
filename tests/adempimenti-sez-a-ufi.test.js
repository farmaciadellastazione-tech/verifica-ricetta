import { describe, it, expect } from 'vitest';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// Confronto col gestionale UFI del 23/12/2026, Contramal fiale (sez. A, all. III-bis):
// - elementi della ricetta a ricalco: cognome e nome dell'assistito; dose, posologia e
//   modo di somministrazione; indirizzo e telefono professionale del medico; data,
//   firma e timbro personale del medico (art. 43 c. 1 DPR 309/90);
// - tipo ricetta: ricalco OPPURE ricetta SSN (anche dematerializzata) con esenzione
//   TDL01, per i medicinali dell'allegato III-bis (art. 43 c. 4-bis DPR 309/90).
const { farmaciAdempimenti, farmaciRicetta, farmaciClasse, farmaciSezioneStupefacenti } = globalThis;

const esito = (principi, codici) => ({
  ricetta: farmaciRicetta(codici), regimi: codici.map(codice => ({ codice })), classe: farmaciClasse('A'),
  pt: false, stupefacente: farmaciSezioneStupefacenti(principi, codici), dpc: null,
});
const trova = (aa, re) => aa.find(a => re.test(a.testo));

describe('sez. A: elementi della ricetta a ricalco (art. 43 c. 1)', () => {
  it('posologia, indirizzo e telefono del medico, data, firma e timbro', () => {
    const t = trova(farmaciAdempimenti(esito(['TRAMADOLO CLORIDRATO'], ['RMR'])), /ricetta a ricalco/).testo;
    for (const re of [/cognome e nome/, /dose, posologia e modo di somministrazione/, /indirizzo e (numero di )?telefono professionali? del medico/, /data/, /firma/, /timbro personale del medico/]) expect(t).toMatch(re);
  });
});

describe('sez. A: allegato III-bis anche su ricetta SSN con TDL01 (art. 43 c. 4-bis)', () => {
  it('tramadolo fiale: alternativa SSN anche dematerializzata con esenzione TDL01', () => {
    const r = trova(farmaciAdempimenti(esito(['TRAMADOLO CLORIDRATO'], ['RMR'])), /TDL01/);
    expect(r).toBeTruthy();
    expect(r.testo).toMatch(/dematerializzata/);
    expect(r.fonte).toMatch(/art\. 43 c\. 4-bis/);
  });
  it('morfina fiale: stessa alternativa', () => {
    expect(trova(farmaciAdempimenti(esito(['MORFINA CLORIDRATO'], ['RMR'])), /TDL01/)).toBeTruthy();
  });
  it('metilfenidato (non in allegato III-bis): solo ricalco, niente TDL01', () => {
    expect(trova(farmaciAdempimenti(esito(['METILFENIDATO CLORIDRATO'], ['RMR'])), /TDL01/)).toBeFalsy();
  });
});
