import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// 22/12/2026: verifica ricetta (menu 1-2, prompt in index.html) e "Che ricetta
// serve?" (menu 3, farmaci-core.js) devono dire le stesse cose su erogazione e
// conservazione. In caso di differenza fa testo la modifica piu' recente
// (indicazione dell'utente): timbro di spedizione su RR/RNR bianche comuni =
// buona pratica (scelta del 21/12/2026).
const { farmaciAdempimenti, farmaciRicetta, farmaciClasse, farmaciSezioneStupefacenti } = globalThis;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

const esito = (codici, classe, stupefacente = null) => ({
  ricetta: farmaciRicetta(codici), regimi: codici.map(codice => ({ codice })), classe: farmaciClasse(classe),
  pt: false, stupefacente, dpc: null,
});
const trova = (aa, re) => aa.find(a => re.test(a.testo));
const tramadolo = () => esito(['RNR'], 'A', farmaciSezioneStupefacenti(['TRAMADOLO CLORIDRATO'], ['RNR']));

describe('Che ricetta serve? — sez. D dopo il 2009: documento solo su ricetta bianca', () => {
  it('il documento del ritirante e la copia per 2 anni sono indicati "su ricetta bianca"', () => {
    const doc = trova(farmaciAdempimenti(tramadolo()), /documento di riconoscimento/);
    expect(doc.testo).toMatch(/^Su ricetta bianca/);
    const cons = trova(farmaciAdempimenti(tramadolo()), /2 anni/);
    expect(cons.testo).toMatch(/^Su ricetta bianca/);
  });

  it('su ricetta SSN o a ricalco il documento non serve (art. 45 c. 6-bis)', () => {
    const n = trova(farmaciAdempimenti(tramadolo()), /SSN[^.]*niente documento|niente documento[^.]*SSN/i);
    expect(n).toBeTruthy();
  });

  it('il riepilogo della sezione lo dice', () => {
    expect(farmaciSezioneStupefacenti(['TRAMADOLO CLORIDRATO'], ['RNR']).testo).toMatch(/su ricetta bianca/i);
  });
});

describe('Che ricetta serve? — ricetta SSN (classe A)', () => {
  it('validità della ricetta SSN: 30 giorni', () => {
    const v = trova(farmaciAdempimenti(esito(['RR'], 'A')), /^Su ricetta SSN: vale 30 giorni/);
    expect(v).toBeTruthy();
    expect(v.tipo).toBe('ssn');
  });

  it('timbro della farmacia e fustelle su ricetta SSN (come nel prompt)', () => {
    const t = trova(farmaciAdempimenti(esito(['RNR'], 'A')), /^Su ricetta SSN: applicare le fustelle/);
    expect(t).toBeTruthy();
    expect(t.testo).toMatch(/timbro della farmacia/);
  });

  it('fonte del codice fiscale con la legge di conversione', () => {
    expect(trova(farmaciAdempimenti(esito(['RR'], 'A')), /codice fiscale del paziente/).fonte).toMatch(/L\. 326\/2003/);
  });
});

describe('prompt — timbro di spedizione allineato a "Che ricetta serve?"', () => {
  const regola = (html.match(/TIMBRO DI SPEDIZIONE \(regola generale[^\n]*/) || [''])[0];

  it('c\'è la regola generale: bianca comune = buona pratica, "attenzione"', () => {
    expect(regola).toMatch(/buona pratica/);
    expect(regola).toMatch(/"attenzione"/);
    expect(regola).toMatch(/MAI "errore"/);
  });

  it('resta "errore" su SSN e stupefacenti', () => {
    expect(regola).toMatch(/SSN/);
    expect(regola).toMatch(/stupefacenti/);
    expect(regola).toMatch(/"errore"/);
  });

  it('le righe "TUTTE: timbro" e NON_VALIDA rimandano alla regola', () => {
    expect(html).not.toMatch(/\* TUTTE: timbro di spedizione con data leggibile sull'immagine\.\n/);
    expect(html).toMatch(/timbro spedizione assente \(vedi TIMBRO DI SPEDIZIONE/);
  });
});

describe('prompt — sezione D: riepilogo coerente con le regole di dettaglio', () => {
  it('la riga riassuntiva distingue prima e dopo il 15/06/2009', () => {
    const riga = (html.match(/\* Sezione D = [^\n]*/) || [''])[0];
    expect(riga).toMatch(/15\/6\/2009|15\/06\/2009/);
    expect(riga).toMatch(/6 mesi/);
    expect(riga).toMatch(/2 anni/);
    expect(riga).toMatch(/bianca/);
  });

  it('NON_VALIDA: documento mancante per le sostanze post-2009 solo su ricetta bianca', () => {
    expect(html).toMatch(/Palexia, remimazolam - e la ricetta e' una BIANCA CARTACEA/);
  });
});

describe('prompt — limitative e consegna frazionata (come in "Che ricetta serve?")', () => {
  it('limitative RRL/RNRL: prescrittore specialista o centro (art. 93)', () => {
    expect(html).toMatch(/RICETTE LIMITATIVE \(RRL\/RNRL[^\n]*specialista[^\n]*art\. 93/);
  });

  it('stupefacenti: consegna ridotta o frazionata annotata e medico avvisato (art. 45 c. 10-bis)', () => {
    expect(html).toMatch(/CONSEGNA RIDOTTA O FRAZIONATA[^\n]*annot[^\n]*medico[^\n]*10-bis/);
  });
});

// Revisione 22/12/2026: il modulo a ricalco ha una regola sua (documento sempre,
// DM 10/03/2006): l'esclusione dell'art. 45 c. 6-bis non significa "niente
// documento". Sulla bianca RNR la farmacia trattiene l'originale.
describe('revisione — ricalco e conservazione sez. D dopo il 2009', () => {
  it('"Che ricetta serve?" non dice mai che sul ricalco il documento non serve', () => {
    const t = farmaciAdempimenti(tramadolo()).map(a => a.testo).join(' | ');
    expect(t).not.toMatch(/ricalco[^|]*niente documento/i);
    expect(farmaciSezioneStupefacenti(['TRAMADOLO CLORIDRATO'], ['RNR']).testo).not.toMatch(/ricalco no/);
  });

  it('su ricetta bianca si conserva la ricetta (non una copia) per 2 anni', () => {
    const c = trova(farmaciAdempimenti(tramadolo()), /2 anni/);
    expect(c.testo).toMatch(/^Su ricetta bianca: conservare la ricetta per 2 anni/);
  });

  it('prompt: il riepilogo della sez. D non esclude il documento sul ricalco', () => {
    const riga = (html.match(/\* Sezione D = [^\n]*/) || [''])[0];
    expect(riga).not.toMatch(/ricalco niente documento/);
    expect(riga).toMatch(/ricalco[^.;]*documento sempre/);
  });
});
