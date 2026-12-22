import { describe, it, expect } from 'vitest';
import { oggettoElencoFofi, titoliElencoFofi, trattamentoMail } from '../regole-core.js';

// Mail dell'Ordine SP con oggetto generico "Circolari FOFI nr. 16211-16212-…":
// i titoli delle circolari stanno solo nel corpo. Il 22/12/2026 la pipeline regole
// l'ha saltata guardando il solo oggetto, e con lei la 16214 (stupefacenti su
// ricetta dematerializzata non SSN). Corpo reale (testo della mail), ridotto.
const CORPO_22_12 = ' Circolari FOFI nr. 16211-16212-16213-16214 Circolari FOFI nr. 16211-16212-16213-16214\n\n| |\n\n| Buongiorno, si ricevono e si inoltrano le circolari FOFI in allegato, per opportuna conoscenza : * *16211 : Comunicazione cessata commercializzazione KEPPRA** *16212 : ISS - Numero Verde Nazionale Unico Dipendenze** *16213 : AIFA – Nota informativa importante di sicurezza Mounjaro (tirzepatide) – Nuove misure contraccettive per le donne che usano contraccettivi orali** *16214 : Ministero della Salute: prescrizione di medicinali contenenti sostanze stupefacenti o psicotrope con ricetta dematerializzata non a carico del Servizio Sanitario Nazionale* Cordiali saluti. *Margherita Bonfili * *Funzionario giuridico amministrativo*';

// Stesso elenco come arriva in testo semplice da mailparser (una circolare per riga).
const CORPO_RIGHE = 'Buongiorno, si ricevono e si inoltrano le circolari FOFI in allegato, per opportuna conoscenza :\n\n16193 : Revoca AIC medicinali\n16195 : RETTIFICA Revoca AIC TENOFOVIR DISOPROXIL SANDOZ\n16196 : Revoca AIC medicinali vari\n\nCordiali saluti.';

describe('oggettoElencoFofi — oggetto generico con i soli numeri', () => {
  it('riconosce le mail "Circolari FOFI nr. …" dell\'Ordine', () => {
    for (const s of [
      'Circolari FOFI nr. 16211-16212-16213-16214',
      'Circolari  FOFI nr. 16193 -16195 -16196',
      'Circolari FOFI nr. 16185 - 16189 -16191',
      'Circolare FOFI nr. 16207',
    ]) expect(oggettoElencoFofi(s), s).toBe(true);
  });

  it('non tocca gli oggetti che dicono già di cosa parlano', () => {
    for (const s of [
      '272 -AIFA-AIFA - NOTA INFORMATIVA IMPORTANTE DI SICUREZZA (NIIS) SU MOUNJARO ( TIRZEPATIDE)',
      'circ FF.Lig 0113 del 18-12-26 DPC - inventario al 31-12-2026. Operatività farmacia',
      'Trasmissione Circolari  REGIONE LIGURIA',
      '',
    ]) expect(oggettoElencoFofi(s), s).toBe(false);
  });
});

describe('titoliElencoFofi — i titoli delle circolari dal corpo', () => {
  it('mail del 22/12/2026 (elenco su una riga con asterischi)', () => {
    expect(titoliElencoFofi(CORPO_22_12)).toEqual([
      '16211 : Comunicazione cessata commercializzazione KEPPRA',
      '16212 : ISS - Numero Verde Nazionale Unico Dipendenze',
      '16213 : AIFA – Nota informativa importante di sicurezza Mounjaro (tirzepatide) – Nuove misure contraccettive per le donne che usano contraccettivi orali',
      '16214 : Ministero della Salute: prescrizione di medicinali contenenti sostanze stupefacenti o psicotrope con ricetta dematerializzata non a carico del Servizio Sanitario Nazionale',
    ]);
  });

  it('elenco una circolare per riga', () => {
    expect(titoliElencoFofi(CORPO_RIGHE)).toEqual([
      '16193 : Revoca AIC medicinali',
      '16195 : RETTIFICA Revoca AIC TENOFOVIR DISOPROXIL SANDOZ',
      '16196 : Revoca AIC medicinali vari',
    ]);
  });

  it('corpo vuoto o senza elenco → nessun titolo', () => {
    expect(titoliElencoFofi('')).toEqual([]);
    expect(titoliElencoFofi(undefined)).toEqual([]);
    expect(titoliElencoFofi('Buongiorno, si trasmette la circolare in allegato. Cordiali saluti.')).toEqual([]);
  });
});

describe('trattamentoMail — oggetto generico giudicato sui titoli del corpo', () => {
  it('22/12/2026: la 16214 va "da valutare a mano", la 16213 (AIFA) a Gemini', () => {
    const t = trattamentoMail('Circolari FOFI nr. 16211-16212-16213-16214', CORPO_22_12);
    expect(t.gemini).toBe(true);
    expect(t.avviso).toBe(true);
    expect(t.titoliAvviso).toEqual([
      '16214 : Ministero della Salute: prescrizione di medicinali contenenti sostanze stupefacenti o psicotrope con ricetta dematerializzata non a carico del Servizio Sanitario Nazionale',
    ]);
  });

  it('elenco senza circolari pertinenti (revoche AIC) → scartata come prima', () => {
    expect(trattamentoMail('Circolari  FOFI nr. 16193 -16195 -16196', CORPO_RIGHE))
      .toEqual({ gemini: false, avviso: false, titoliAvviso: [] });
  });

  it('oggetto normale: decide l\'oggetto, il corpo non conta', () => {
    expect(trattamentoMail('241 -AIFA-DETERMINAZIONI. AGGIORNAMENTO NOTA AIFA 31.', CORPO_22_12))
      .toEqual({ gemini: true, avviso: false, titoliAvviso: [] });
    expect(trattamentoMail('Nuovo punto prelievi nel DSS18', CORPO_22_12))
      .toEqual({ gemini: false, avviso: false, titoliAvviso: [] });
  });
});

// Dalla revisione del codice (22/12/2026)
import { numeriPerGemini } from '../regole-core.js';

describe('titoliElencoFofi — titoli che vanno a capo o con parole in grassetto', () => {
  it('un titolo spezzato su due righe resta intero (la parola che conta è nella seconda)', () => {
    const corpo = 'per opportuna conoscenza :\n\n16214 : Ministero della Salute: prescrizione di medicinali contenenti\nsostanze stupefacenti o psicotrope con ricetta dematerializzata\n16215 : Revoca AIC medicinali\n\nCordiali saluti.';
    expect(titoliElencoFofi(corpo)).toEqual([
      '16214 : Ministero della Salute: prescrizione di medicinali contenenti sostanze stupefacenti o psicotrope con ricetta dematerializzata',
      '16215 : Revoca AIC medicinali',
    ]);
    expect(trattamentoMail('Circolari FOFI nr. 16214-16215', corpo).avviso).toBe(true);
  });

  it('una parola in grassetto (*…*) dentro il titolo non lo tronca', () => {
    const corpo = '* *16220 : Ministero della Salute: medicinali *stupefacenti* su ricetta dematerializzata** *16221 : Corso ECM* Cordiali saluti.';
    expect(titoliElencoFofi(corpo)).toEqual([
      '16220 : Ministero della Salute: medicinali stupefacenti su ricetta dematerializzata',
      '16221 : Corso ECM',
    ]);
  });

  it('dopo l\'ultimo titolo un paragrafo nuovo non entra nel titolo', () => {
    const corpo = '16193 : Revoca AIC medicinali\n\nAllegati\n16193.pdf';
    expect(titoliElencoFofi(corpo)).toEqual(['16193 : Revoca AIC medicinali']);
  });
});

describe('trattamentoMail — oggetto-elenco già pertinente', () => {
  it('l\'avviso stupefacenti del corpo non si perde se l\'oggetto è già pertinente', () => {
    const corpo = '16230 : AIFA Nota 13 aggiornamento\n16231 : Ministero della Salute: medicinali stupefacenti su ricetta dematerializzata\n\nCordiali saluti.';
    const t = trattamentoMail('Circolari FOFI nr. 16230-16231 Nota AIFA 13', corpo);
    expect(t.gemini).toBe(true);
    expect(t.avviso).toBe(true);
  });
});

describe('numeriPerGemini — solo le circolari pertinenti dell\'elenco vanno a Gemini', () => {
  it('22/12/2026: solo la 16213 (AIFA Mounjaro)', () => {
    expect(numeriPerGemini('Circolari FOFI nr. 16211-16212-16213-16214', CORPO_22_12)).toEqual([16213]);
  });

  it('oggetto già pertinente o mail non-elenco: nessun filtro (null = tutti i PDF)', () => {
    expect(numeriPerGemini('Circolari FOFI nr. 16230-16231 Nota AIFA 13', CORPO_22_12)).toBeNull();
    expect(numeriPerGemini('241 -AIFA-DETERMINAZIONI. AGGIORNAMENTO NOTA AIFA 31.', CORPO_22_12)).toBeNull();
  });
});
