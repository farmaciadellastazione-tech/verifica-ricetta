import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// RCP Caverject 10 e 20 microgrammi/ml (flaconcino), par. 4.2, testo AIFA disponibile dal
// 07/11/2026: "NOTA: nella ricetta il medico prescrittore deve dichiarare d'aver fornito al
// paziente tutte le informazioni sulle dosi, sugli effetti collaterali, sulle modalità
// tecniche necessarie per una utilizzazione informata del prodotto." L'RCP delle cartucce
// a doppia camera (10 e 20 microgrammi) non la riporta. Segnalazione dell'utente del
// 23/12/2026 (confronto UFI).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const { prodottiDaRispostaAifa, farmaciRaggruppa, farmaciAdempimenti, cercaDpc, contingentato } = globalThis;
const DPC = { cerca: r => cercaDpc(r), contingentato: r => contingentato(r) };
const gruppi = () => prodottiDaRispostaAifa(JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/aifa/caverject.json'), 'utf8'))).prodotti
  .flatMap(p => farmaciRaggruppa(p, DPC).gruppi);
const testi = g => farmaciAdempimenti(g.esito).map(a => a.testo).join('\n');
const DICH = /dichiarare di aver fornito al paziente[^\n]*dosi[^\n]*effetti collaterali/;

describe('Che ricetta serve?: dichiarazione del medico sul Caverject', () => {
  it('flaconcino (10 o 20 mcg/ml): la dichiarazione è richiesta, con la fonte RCP', () => {
    const fl = gruppi().filter(g => g.confezioni.every(c => !/CARTUCC/i.test(c.descrizione)));
    expect(fl.length).toBeGreaterThan(0);
    for (const g of fl) {
      expect(testi(g)).toMatch(DICH);
      expect(farmaciAdempimenti(g.esito).find(a => DICH.test(a.testo)).fonte).toMatch(/RCP/);
    }
  });
  it('cartucce a doppia camera: niente dichiarazione', () => {
    const ca = gruppi().filter(g => g.confezioni.every(c => /CARTUCC/i.test(c.descrizione)));
    expect(ca.length).toBeGreaterThan(0);
    for (const g of ca) expect(testi(g)).not.toMatch(DICH);
  });
});

describe('prompt: dichiarazione del medico sul Caverject', () => {
  const riga = html.split('\n').find(r => /CAVERJECT/.test(r) && /dichiar/.test(r)) || '';
  it('regola presente: flaconcino sì, cartucce no, assente -> "attenzione"', () => {
    expect(riga).toMatch(/dosi/);
    expect(riga).toMatch(/effetti collaterali/);
    expect(riga).toMatch(/cartucc/i);
    expect(riga).toMatch(/"attenzione"/);
    expect(riga).toMatch(/RCP/);
  });
});
