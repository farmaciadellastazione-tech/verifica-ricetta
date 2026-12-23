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

// Scheda UFI Ritalin (metilfenidato, sez. A, 23/12/2026): "un solo medicinale per una
// cura di durata non superiore a 30 giorni"; ricalco in triplice copia, "1 copia
// trattenuta dal farmacista"; "conservazione di una copia della ricetta per 2 anni
// dall'ultima registrazione".
describe('sez. A fuori dall\'allegato III-bis (Ritalin)', () => {
  it('niente eccezione dei 2 medicinali, che vale solo per l\'allegato III-bis', () => {
    const t = trova(farmaciAdempimenti(esito(['METILFENIDATO CLORIDRATO'], ['RMR'])), /ricetta a ricalco/).testo;
    expect(t).toMatch(/un solo medicinale/);
    expect(t).not.toMatch(/2 medicinali/);
  });
  it('allegato III-bis (morfina fiale): l\'eccezione dei 2 medicinali resta', () => {
    expect(trova(farmaciAdempimenti(esito(['MORFINA CLORIDRATO'], ['RMR'])), /ricetta a ricalco/).testo).toMatch(/2 medicinali/);
  });
  it('si conserva la copia trattenuta dal farmacista, non "l\'originale"', () => {
    const r = trova(farmaciAdempimenti(esito(['METILFENIDATO CLORIDRATO'], ['RMR'])), /2 anni dall'ultima registrazione/);
    expect(r.testo).toMatch(/copia trattenuta dalla farmacia/);
    expect(r.testo).not.toMatch(/originale/);
  });
});
