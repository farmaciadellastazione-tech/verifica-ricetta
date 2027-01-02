// Seconda parte degli avvisi dalla casella dell'ufficio dell'Ordine: esito della
// corsa, parole dell'oggetto, istruzioni al revisore (revisione del 31/12/2026).
import { describe, it, expect, vi } from 'vitest';
import { oggettoAvvisoUfficio, avvisiCasellaOrdine, esitoConAvvisi } from '../tools/update-regole.mjs';

const client = oggetti => ({
  search: async () => oggetti.map((_, i) => i),
  fetchOne: async uid => ({ envelope: { subject: oggetti[uid], messageId: `<${uid}@b>`, date: new Date('2026-12-31T10:00:00Z') } }),
});
const corsa = async oggetti => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const r = await avvisiCasellaOrdine(client(oggetti), { giorni: 30, esaminate: new Set(), giaInseriti: new Set() });
  const stampato = log.mock.calls.flat().join('\n');
  log.mockRestore();
  return { r, stampato };
};

describe('esitoConAvvisi', () => {
  it('Gemini fallito su tutte le circolari: errore anche se c\'è un avviso', () => {
    expect(esitoConAvvisi({ lette: 0, erroriGemini: 3, segnalati: 1 })).toBe(1);
  });
  it('solo un avviso, nessuna circolare: la PR va aperta', () => {
    expect(esitoConAvvisi({ lette: 0, erroriGemini: 0, segnalati: 1 })).toBe(0);
  });
  it('niente di nuovo / circolari lette: come prima', () => {
    expect(esitoConAvvisi({ lette: 0, erroriGemini: 0, segnalati: 0 })).toBe(3);
    expect(esitoConAvvisi({ lette: 2, erroriGemini: 1, segnalati: 0 })).toBe(0);
  });
});

describe('oggetti degli avvisi', () => {
  it('riconosce anche sinonimi e parole affini', () => {
    for (const s of ['Bollettario rubato Dr. Rossi', 'Prescrizioni sospette di Lormetazepam', 'Timbro sottratto',
      'Modulario smarrito', 'Fotocopia di una prescrizione']) expect(oggettoAvvisoUfficio(s), s).toBe(true);
  });
  it('le mail scartate si contano nel log, senza oggetto', async () => {
    const { r, stampato } = await corsa(['Corso Mario Rossi', 'Chiusura uffici']);
    expect(r.avvisi).toEqual([]);
    expect(stampato).toMatch(/2 mail/);
    expect(stampato).not.toMatch(/Rossi|Chiusura/);
  });
});

describe('istruzioni al revisore', () => {
  it('voce su dev e PR da mergiare anche se la mail non riguarda ricette', async () => {
    const { r } = await corsa(['Segnalazione']);
    expect(r.avvisi[0].problemi[0]).toMatch(/su dev/);
    expect(r.avvisi[0].problemi[0]).toMatch(/mergiare la PR anche se/);
  });
});
