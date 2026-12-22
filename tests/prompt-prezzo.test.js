import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// 22/12/2026: il prezzo praticato è obbligatorio solo sulle ricette di
// preparazioni galeniche (art. 37 R.D. 1706/1938, limitato alle galeniche dal
// Consiglio di Stato, sent. 5574/2009; "Guida pratica per il farmacista" FOFI
// 2010). Per le specialità è buona pratica: nella verifica a posteriori il prezzo
// mancante è "attenzione", mai "errore", e non rende la ricetta NON_VALIDA.
// Il prezzo si appone alla spedizione: lo si controlla solo sulle ricette già spedite.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const regola = (html.match(/PREZZO PRATICATO \(regola generale[^\n]*/) || [''])[0];

describe('prompt — prezzo praticato', () => {
  it('c\'è la regola generale con le fonti', () => {
    expect(regola).toMatch(/R\.D\. 1706\/1938/);
    expect(regola).toMatch(/5574\/2009/);
    expect(regola).toMatch(/galenic/);
  });

  it('specialità: prezzo mancante = "attenzione", mai "errore", non incide su NON_VALIDA', () => {
    expect(regola).toMatch(/specialit[aà][^.]*"attenzione"/);
    expect(regola).toMatch(/MAI "errore"/);
    expect(regola).toMatch(/NON_VALIDA/);
  });

  it('galeniche (magistrali/officinali): prezzo mancante = "errore"', () => {
    expect(regola).toMatch(/galenic[^.]*"errore"/);
  });

  it('vale anche quando il farmacista dichiara "NON annotato"', () => {
    expect(regola).toMatch(/NON annotato/);
    const dichiarato = (html.match(/- Se il farmacista dichiara "ASSENTE" o "NON annotato"[^\n]*/) || [''])[0];
    expect(dichiarato).toMatch(/PREZZO PRATICATO/);
  });

  it('pre-controllo: il prezzo si annota alla spedizione, come buona pratica per le specialità', () => {
    const azione = (html.match(/\* Bianca privata \(RR, RNR, stupefacenti su bianca\):[^\n]*/) || [''])[0];
    expect(azione).toMatch(/[Aa]lla spedizione/);
    expect(azione).toMatch(/buona pratica/);
    expect(azione).not.toMatch(/"Calcolare e annotare prezzo di vendita"/);
  });

  it('il campo "Prezzo annotato" resta solo per le ricette già spedite', () => {
    expect(html).toMatch(/if \(id === 'prezzo-sped-row'\) return \(statoRicetta === 'gia-spedita'/);
  });
});

// Revisione 22/12/2026: il blocco POST non deve contraddire la regola del prezzo.
describe('prompt — blocco POST coerente con PREZZO PRATICATO', () => {
  it('i passi 2 e 3 ("ASSENTE" / assenza -> "errore") fanno eccezione per il prezzo', () => {
    const passo2 = (html.match(/  2\. Se il farmacista ha dichiarato ASSENTE\/NON annotato[^\n]*/) || [''])[0];
    const passo3 = (html.match(/  3\. Altrimenti guarda l'IMMAGINE[^\n]*/) || [''])[0];
    expect(passo2).toMatch(/PREZZO PRATICATO/);
    expect(passo3).toMatch(/PREZZO PRATICATO/);
  });

  it('l\'elenco degli adempimenti post-spedizione rimanda alla regola del prezzo', () => {
    const intro = (html.match(/ADEMPIMENTI POST-SPEDIZIONE DA VERIFICARE[^\n]*\n[^\n]*/) || [''])[0];
    expect(intro).toMatch(/PREZZO PRATICATO/);
  });
});
