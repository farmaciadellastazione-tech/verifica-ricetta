// Avvisi dalla casella dell'ufficio dell'Ordine (mail@ordinefarmacistisp.it):
// testo libero con possibili dati dei pazienti. Vanno SOLO segnalati al revisore
// nella PR delle regole, mai pubblicati. PR, commenti e log sono pubblici: niente
// oggetto né testo della mail. Nomi inventati.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { oggettoAvvisoUfficio, avvisiCasellaOrdine, chiaviFofi } from '../tools/update-regole.mjs';

const require = createRequire(import.meta.url);
const { reportPR } = require('../regole-core.js');

const mail = (subject, messageId) => ({ envelope: { subject, messageId, date: new Date('2026-12-31T10:33:35Z') } });
function clientFinto(messaggi) {
  return {
    ricerche: [],
    async search({ from }) { this.ricerche.push(from); return Object.keys(messaggi).map(Number); },
    async fetchOne(uid) { return messaggi[uid]; },
    download() { throw new Error('il corpo della mail non va scaricato'); },
  };
}

describe('oggettoAvvisoUfficio', () => {
  it('riconosce gli avvisi su ricette, timbri, furti e falsi', () => {
    for (const s of ['Segnalazione  possibile ricetta manomessa', 'I: R: ricetta contraffatta', 'Furto timbro Dr. Rossi',
      'Smarrimento ricettario', 'ATTENZIONE falsificazione', 'Segnalazione urgente']) expect(oggettoAvvisoUfficio(s), s).toBe(true);
  });
  it('lascia fuori la posta ordinaria', () => {
    for (const s of ['Avviso di disponibilità - farmacista libero professionista', 'Offerta vaccinazione anti SARS-CoV-2',
      'RISCONTRO : Farmacia della Stazione – Richiesta nulla osta chiusura straordinaria', '', null]) expect(oggettoAvvisoUfficio(s), String(s)).toBe(false);
  });
});

describe('avvisiCasellaOrdine', () => {
  it('segnala con la sola data: niente oggetto, nomi o iniziali nella PR e nei log', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const c = clientFinto({ 1: mail('Segnalazione ricetta falsa paziente Maria Bianchi X.Y.', '<a@b>') });
    const r = await avvisiCasellaOrdine(c, { giorni: 30, esaminate: new Set(), giaInseriti: new Set() });
    const stampato = log.mock.calls.flat().join('\n');
    log.mockRestore();
    expect(c.ricerche).toEqual(['ordinefarmacistisp.it']);
    expect(r.ids).toEqual(['<a@b>']);
    const pr = reportPR([], [], r.avvisi);
    expect(pr).toContain('31/12/2026');
    expect(pr).toContain('DA VALUTARE A MANO');
    expect(pr + stampato).not.toMatch(/Bianchi|Maria|X\.Y|falsa/);
  });

  it('salta le mail già esaminate, già in banca dati, non pertinenti o senza Message-ID', async () => {
    const o = 'Segnalazione possibile ricetta manomessa';
    const c = clientFinto({ 1: mail(o, '<vista@b>'), 2: mail(o, '<inserita@b>'), 3: mail('Corso', '<corso@b>'), 4: mail(o, '') });
    const r = await avvisiCasellaOrdine(c, { giorni: 30, esaminate: new Set(['<vista@b>']), giaInseriti: new Set(['<inserita@b>']) });
    expect(r).toEqual({ avvisi: [], ids: [] });
  });
});

describe('collegamenti', () => {
  it("l'avviso Lormetazepam del 31/12 è già in banca dati: non va riproposto", () => {
    expect(chiaviFofi(readFileSync('fofi-db.js', 'utf8')).has('<005b01dd9912$64fdf950$2ef9ebf0$@ordinefarmacistisp.it>')).toBe(true);
  });
  it('la pipeline FOFI, che pubblica da sola, non legge la casella dell\'ufficio', () => {
    expect(readFileSync('tools/fetch-fofi-email.mjs', 'utf8')).not.toContain('ordinefarmacistisp');
  });
});
