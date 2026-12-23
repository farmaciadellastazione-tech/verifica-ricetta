import { describe, it, expect } from 'vitest';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// Richiesta del 22/12/2026: tra gli adempimenti mancavano il controllo della
// regolarità della ricetta e l'annotazione del prezzo. Fonti: "Guida pratica per
// il farmacista" FOFI 2010 (elementi obbligatori RR/RNR; art. 88-89 D.Lgs.
// 219/2006); prezzo: art. 37 R.D. 1706/1938, che secondo il Consiglio di Stato
// (sent. 5574/2009) vale solo per le preparazioni galeniche → per le specialità
// è buona pratica, da apporre alla spedizione.
const { farmaciAdempimenti, farmaciRicetta, farmaciClasse, farmaciSezioneStupefacenti } = globalThis;

const esito = (codici, stupefacente = null) => ({
  ricetta: farmaciRicetta(codici), regimi: codici.map(codice => ({ codice })), classe: farmaciClasse('C'),
  pt: false, stupefacente, dpc: null,
});
const trova = (aa, re) => aa.find(a => re.test(a.testo));

describe('controllo della regolarità della ricetta', () => {
  it('RR: è il primo adempimento, con data di redazione e firma (art. 88)', () => {
    const aa = farmaciAdempimenti(esito(['RR']));
    expect(aa[0].testo).toMatch(/^Controllare la regolarità della ricetta/);
    expect(aa[0].testo).toMatch(/data di redazione/);
    expect(aa[0].testo).toMatch(/firma del medico/);
    expect(aa[0].tipo).toBe('obbligo');
    expect(aa[0].fonte).toMatch(/art\. 88/);
  });

  it('RNR: paziente, medico prescrittore, data e firma (art. 89)', () => {
    const aa = farmaciAdempimenti(esito(['RNR']));
    expect(aa[0].testo).toMatch(/^Controllare la regolarità della ricetta/);
    for (const re of [/paziente/, /codice fiscale/, /medico prescrittore/, /data di redazione/, /firma del medico/]) expect(aa[0].testo).toMatch(re);
    expect(aa[0].fonte).toMatch(/art\. 89/);
  });

  // Confronto col gestionale UFI del 23/12/2026 (Aulin, RNR): tra gli elementi
  // della ricetta c'e' il numero di confezioni, campo fisso anche sul promemoria.
  it('RNR: tra gli elementi da controllare c\'è il numero di confezioni', () => {
    const aa = farmaciAdempimenti(esito(['RNR']));
    expect(aa[0].testo).toMatch(/numero di confezioni/);
    const sezD = farmaciAdempimenti(esito(['RNR'], farmaciSezioneStupefacenti(['MORFINA SOLFATO'], ['RNR'])));
    expect(trova(sezD, /regolarità/).testo).toMatch(/numero di confezioni/);
  });

  // FCR Informa (Tab. 5 FU): "dosaggio (se ne esiste più di uno), forma farmaceutica,
  // numero di unità per confezione (se ne esiste più di una) e numero di confezioni totali"
  it('RNR: dosaggio, forma farmaceutica e unità per confezione (Tab. 5 FU)', () => {
    const t = farmaciAdempimenti(esito(['RNR']))[0].testo;
    for (const re of [/dosaggio \(se ne esiste più di uno\)/, /forma farmaceutica/, /unità per confezione \(se ne esiste più di una\)/]) expect(t).toMatch(re);
    expect(farmaciAdempimenti(esito(['RNR']))[0].fonte).toMatch(/Tab\. 5/);
  });

  it('promemoria dematerializzato: al posto della firma codice fiscale del medico e codice di autenticazione', () => {
    expect(farmaciAdempimenti(esito(['RR']))[0].testo).toMatch(/codice di autenticazione/);
  });

  it('stupefacenti non a ricalco: sez. B, C, D come la non ripetibile, sez. E come la ripetibile', () => {
    const sezD = farmaciAdempimenti(esito(['RNR'], farmaciSezioneStupefacenti(['MORFINA SOLFATO'], ['RNR'])));
    expect(trova(sezD, /regolarità/).testo).toMatch(/paziente/);
    const sezE = farmaciAdempimenti(esito(['RR'], farmaciSezioneStupefacenti(['ALPRAZOLAM'], ['RR'])));
    expect(trova(sezE, /regolarità/).testo).toMatch(/firma del medico/);
    expect(trova(sezE, /regolarità/).testo).not.toMatch(/paziente/);
  });

  it('OSP (non vendibile): nessun adempimento in più', () => {
    expect(farmaciAdempimenti(esito(['OSP']))).toHaveLength(1);
  });
});

describe('annotazione del prezzo praticato', () => {
  for (const [nome, e] of [
    ['RR', esito(['RR'])],
    ['RNR', esito(['RNR'])],
    ['sez. E', esito(['RR'], farmaciSezioneStupefacenti(['ALPRAZOLAM'], ['RR']))],
    ['sez. A', esito(['RMR'], farmaciSezioneStupefacenti(['METILFENIDATO CLORIDRATO'], ['RMR']))],
  ]) {
    it(`${nome}: alla spedizione, buona pratica (obbligo solo per le galeniche)`, () => {
      const p = trova(farmaciAdempimenti(e), /prezzo praticato/);
      expect(p, nome).toBeTruthy();
      expect(p.testo).toMatch(/[Aa]lla spedizione/);
      expect(p.tipo).toBe('buona-pratica');
      expect(p.fonte).toMatch(/R\.D\. 1706\/1938/);
      expect(p.fonte).toMatch(/5574\/2009/);
      expect(p.fonte).toMatch(/galenich/);
    });
  }

  it('senza ricetta o non vendibile: niente prezzo', () => {
    expect(trova(farmaciAdempimenti(esito(['SOP'])), /prezzo/)).toBeUndefined();
    expect(trova(farmaciAdempimenti(esito(['OSP'])), /prezzo/)).toBeUndefined();
  });
});

// Revisione 22/12/2026
describe('revisione: prezzo solo su ricetta bianca, sez. E non ripetibile', () => {
  it('il prezzo si riferisce alla ricetta bianca (sulla SSN c\'è la fustella)', () => {
    const p = trova(farmaciAdempimenti(esito(['RR'])), /prezzo praticato/);
    expect(p.testo).toMatch(/^Su ricetta bianca/);
  });

  it('sez. E con regime RNR: controllo di regolarità della non ripetibile', () => {
    const s = { sezione: 'E', documento: false, testo: '' };
    expect(trova(farmaciAdempimenti(esito(['RNR'], s)), /regolarità/).testo).toMatch(/paziente/);
    expect(trova(farmaciAdempimenti(esito(['RR'], s)), /regolarità/).testo).not.toMatch(/paziente/);
  });
});
