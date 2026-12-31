// Avvisi dell'Ordine SP spediti dalla casella dell'ufficio
// (mail@ordinefarmacistisp.it) invece che da fofiruf.it: caso del 31/12/2026,
// "Segnalazione possibile ricetta manomessa". Nomi inventati.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { cercaAvvisiOrdine } from '../tools/fetch-fofi-email.mjs';

const require = createRequire(import.meta.url);
const { isAvvisoOrdine, ordineAvvisoEntry } = require('../fofi-avvisi.js');

const OGGETTO = 'Segnalazione  possibile ricetta manomessa';
const corpo = (paziente = 'una sua paziente X.Y. avrebbe') =>
  `Buongiorno ,\n\nla Dottoressa M. Anna Verdi ci segnala che ${paziente}\nfotocopiato una sua ricetta, emessa in data 16/12, con la prescrizione del\nfarmaco Lormetazepam ;\n\nsi prega pertanto di prestare attenzione.\n\nCordiali saluti.\n\nCarla Neri\n\nFunzionario giuridico amministrativo\n\ntel 0187 000000`;
const voce = text => ordineAvvisoEntry({ subject: OGGETTO, text, date: '31/12/2026', key: '<a@b>' });

describe('ordineAvvisoEntry — avviso senza virgolette dalla casella dell\'Ordine', () => {
  it('tiene medico, data e farmaco; via saluto, firma e recapiti', () => {
    const { tx } = voce(corpo());
    expect(tx).toContain('Dottoressa M. Anna Verdi');
    expect(tx).toContain('emessa in data 16/12');
    expect(tx).toContain('Lormetazepam');
    expect(tx).not.toMatch(/buongiorno|Carla Neri|funzionario|0187/i);
  });

  it('iniziali del paziente senza parentesi né la parola "iniziali" → tolte', () => {
    for (const forma of [
      'una sua paziente X.Y. avrebbe', 'una sua paziente X. Y. avrebbe',
      'una sua paziente XY avrebbe', 'una sua paziente, X.Y., avrebbe',
      "un'assistita X.Y. avrebbe", 'la Sig.ra X.Y. avrebbe', 'il signor X.Y. avrebbe',
    ]) {
      const { tx } = voce(corpo(forma));
      expect(tx, forma).not.toMatch(/X\s*\.?\s*Y/);
      expect(tx, forma).toMatch(/avrebbe fotocopiato/);
    }
  });

  it('le iniziali del medico restano', () => {
    const { tx } = voce('Buongiorno, la paziente ha usato una ricetta falsa del Dott. G.B. Verdi con prescrizione di Lormetazepam. Cordiali saluti');
    expect(tx).toContain('Dott. G.B. Verdi');
  });
});

describe('isAvvisoOrdine — corrispondenza privata', () => {
  it('avviso e inoltro sì, risposte no', () => {
    expect(isAvvisoOrdine(OGGETTO)).toBe(true);
    expect(isAvvisoOrdine('I: ' + OGGETTO)).toBe(true);
    for (const p of ['R: ', 'RE: ', 'Re : ', 'RISCONTRO : ']) expect(isAvvisoOrdine(p + OGGETTO), p).toBe(false);
  });
});

describe('cercaAvvisiOrdine — caselle dell\'Ordine', () => {
  const mail = (id, subject = OGGETTO) => `From: x@y.it\r\nSubject: ${subject}\r\nMessage-ID: ${id}\r\nDate: Thu, 31 Dec 2026 11:33:35 +0100\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${corpo()}`;
  // caselle: mittente → uid; un uid può comparire in entrambe le ricerche
  const client = (caselle, messaggi) => ({
    search: async ({ from }) => caselle[from] || [],
    download: async uid => ({ content: [Buffer.from(messaggi[uid])] }),
  });

  it('legge sia fofiruf.it sia ordinefarmacistisp.it', async () => {
    const c = client({ 'fofiruf.it': [1], 'ordinefarmacistisp.it': [2] }, { 1: mail('<uno@a>'), 2: mail('<due@b>') });
    const r = await cercaAvvisiOrdine(c, { chiavi: new Set() });
    expect(r.map(x => x.entry.k)).toEqual(['<uno@a>', '<due@b>']);
    expect(r[1].entry.d).toBe('31/12/2026');
  });

  it('non riaccoda una mail già in banca dati e ignora le altre mail dell\'ufficio', async () => {
    const c = client({ 'ordinefarmacistisp.it': [1, 2] }, { 1: mail('<uno@a>'), 2: mail('<due@b>', 'Avviso di disponibilita') });
    expect(await cercaAvvisiOrdine(c, { chiavi: new Set(['<uno@a>']) })).toEqual([]);
  });
});
