import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// Acitretina (Neotigason, Zorias): RCP AIFA Neotigason (testo disponibile dall'11/04/2021),
// par. 4.2 "Prescrizione e restrizioni della dispensazione": prescrizione su diagnosi e
// piano terapeutico del dermatologo; in base al piano (durata massima 6 mesi) prescrive
// anche il medico curante; per le donne in eta' fertile al massimo 30 giorni di terapia,
// nuova prescrizione per proseguire, dispensazione entro 7 giorni dalla data di
// prescrizione; capsule inutilizzate restituite al farmacista. AIFA: RNRL, classe A, PT.
// Scheda UFI Neotigason 25 mg (23/12/2026). Segnalazione dell'utente del 23/12/2026.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const { prodottiDaRispostaAifa, farmaciRaggruppa, farmaciAdempimenti, cercaDpc, contingentato } = globalThis;
const DPC = { cerca: r => cercaDpc(r), contingentato: r => contingentato(r) };
const aa = () => {
  const p = prodottiDaRispostaAifa(JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/aifa/neotigason.json'), 'utf8'))).prodotti[0];
  return farmaciAdempimenti(farmaciRaggruppa(p, DPC).gruppi[0].esito);
};
const t = () => aa().map(a => a.testo).join('\n');

describe('Che ricetta serve?: acitretina (Neotigason)', () => {
  it('donne in età fertile: 7 giorni dalla prescrizione, al massimo 30 giorni di terapia', () => {
    expect(t()).toMatch(/donne in età fertile[^\n]*7 giorni dalla data di prescrizione/);
    expect(t()).toMatch(/30 giorni di terapia/);
  });
  it('piano terapeutico del dermatologo (6 mesi), poi anche il medico curante', () => {
    expect(t()).toMatch(/piano terapeutico del dermatologo[^\n]*6 mesi[^\n]*medico curante/);
    expect(t()).not.toMatch(/Verificare che il prescrittore sia lo specialista o il centro/);
  });
  it('capsule non utilizzate riconsegnate; fonte RCP', () => {
    expect(t()).toMatch(/capsule non utilizzate/);
    expect(aa().find(a => /7 giorni/.test(a.testo)).fonte).toMatch(/RCP/);
  });
  it('niente regole dell\'isotretinoina (data di certificazione, modulo AIFA)', () => {
    expect(t()).not.toMatch(/data di certificazione|modulo AIFA/);
  });
});

describe('prompt: acitretina', () => {
  const riga = html.split('\n').find(r => /ACITRETINA/.test(r) && /7 giorni/.test(r)) || '';
  it('regola presente: donne in età fertile, 7 giorni, 30 giorni, piano del dermatologo', () => {
    expect(riga).toMatch(/donne in eta' fertile/);
    expect(riga).toMatch(/piano terapeutico/);
    expect(riga).toMatch(/medico curante/);
    expect(riga).toMatch(/"errore"/);
    expect(riga).toMatch(/"attenzione"/);
    expect(riga).toMatch(/RCP/);
  });
});
