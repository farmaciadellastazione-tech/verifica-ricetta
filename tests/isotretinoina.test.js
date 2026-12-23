import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// Isotretinoina ad uso sistemico: Nota informativa AIFA marzo 2009 (modulo di
// prescrizione, GU 43/2009; programma di prevenzione del rischio teratogeno, GU 261/2005).
// Ricetta SSN o bianca da usare una sola volta, valida 7 giorni dalla data di emissione;
// sulla ricetta posologia, data di certificazione (test di gravidanza negativo) e
// fabbisogno per al massimo 30 giorni; se le due date sono diverse, contattare il medico
// e contare i 7 giorni dalla meno recente; prima prescrizione del dermatologo con il
// modulo AIFA, le successive anche del MMG; per i maschi valgono 7 giorni e 30 giorni.
// Conferma: scheda UFI Isotretinoina DIFA 20 mg (23/12/2026). Scelta dell'utente del
// 23/12/2026: aggiungere le regole in "Che ricetta serve?" e nella verifica.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const { prodottiDaRispostaAifa, farmaciRaggruppa, farmaciAdempimenti, farmaciEsitoConfezione, cercaDpc, contingentato } = globalThis;
const fixture = n => JSON.parse(readFileSync(resolve(ROOT, `tests/fixtures/aifa/${n}.json`), 'utf8'));
const DPC = { cerca: r => cercaDpc(r), contingentato: r => contingentato(r) };
const adempimenti = (nome, forma) => {
  const p = prodottiDaRispostaAifa(fixture(nome)).prodotti.find(x => x.forma.toLowerCase().startsWith(forma.toLowerCase()));
  return farmaciAdempimenti(farmaciRaggruppa(p, DPC).gruppi[0].esito);
};
const testi = aa => aa.map(a => a.testo).join('\n');

describe('Che ricetta serve?: isotretinoina sistemica (Aisoskin)', () => {
  const aa = adempimenti('aisoskin', '20 mg');
  const t = testi(aa);
  it('validità 7 giorni, non 30', () => {
    expect(t).toMatch(/7 giorni/);
    expect(t).not.toMatch(/vale 30 giorni/);
  });
  it('data di certificazione, posologia, al massimo 30 giorni di terapia', () => {
    expect(t).toMatch(/data di certificazione/);
    expect(t).toMatch(/posologia/);
    expect(t).toMatch(/30 giorni di terapia/);
  });
  it('due date diverse: contattare il medico, 7 giorni dalla meno recente', () => {
    expect(t).toMatch(/meno recente/);
    expect(t).toMatch(/contattare il medico/);
  });
  it('prima prescrizione del dermatologo con il modulo AIFA', () => {
    expect(t).toMatch(/prima prescrizione[^\n]*dermatologo[^\n]*modulo AIFA/i);
  });
  it('nuova confezione solo con nuova ricetta; capsule non usate riconsegnate', () => {
    expect(t).toMatch(/nuova ricetta/);
    expect(t).toMatch(/capsule non utilizzate/);
  });
  it('vale anche su ricetta SSN: niente "30 giorni" per la SSN', () => {
    expect(t).not.toMatch(/Su ricetta SSN: vale 30 giorni/);
    expect(t).toMatch(/SSN[^\n]*7 giorni|7 giorni[^\n]*SSN/);
  });
  it('fonte: Nota AIFA 2009', () => {
    expect(aa.find(a => /7 giorni/.test(a.testo)).fonte).toMatch(/AIFA/);
  });
});

describe('isotretinoina topica: regole normali', () => {
  it('un gel non segue il programma (niente 7 giorni)', () => {
    const conf = { aic: '000000000', descrizione: 'GEL 30 G', regimi: ['RR'], classe: 'C', pt: false };
    const prodotto = { nome: 'TOPICO', forma: '0.05% GEL', formaFarmaceutica: 'Gel', principi: ['ISOTRETINOINA'] };
    const t = testi(farmaciAdempimenti(farmaciEsitoConfezione(conf, prodotto, null)));
    expect(t).not.toMatch(/7 giorni/);
  });
});

describe('prompt: isotretinoina sistemica', () => {
  const riga = html.split('\n').find(r => /ISOTRETINOINA/.test(r) && /7 giorni/.test(r)) || '';
  it('regola presente con 7 giorni, data di certificazione, 30 giorni, dermatologo', () => {
    expect(riga).toMatch(/data di certificazione/);
    expect(riga).toMatch(/30 giorni/);
    expect(riga).toMatch(/dermatologo/);
    expect(riga).toMatch(/meno recente/);
    expect(riga).toMatch(/Nota AIFA/);
  });
  it('scaduta oltre 7 giorni -> errore; data di certificazione mancante -> attenzione; topica esclusa', () => {
    expect(riga).toMatch(/oltre i 7 giorni[^.]*"errore"/);
    expect(riga).toMatch(/"attenzione"/);
    expect(riga).toMatch(/topic/i);
  });
});
