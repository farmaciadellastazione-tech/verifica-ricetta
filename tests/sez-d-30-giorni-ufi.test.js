import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../dpc-core.js';
import '../dpc-liguria.js';
import '../farmaci-core.js';

// Confronto col gestionale UFI del 23/12/2026, Contramal compresse (sez. D, all. III-bis):
// "La ricetta SSN puo' comprendere fino a 2 medicinali diversi tra loro o uno stesso in
// due dosaggi differenti per una cura di durata non superiore a 30 giorni. Per
// prescrizioni in regime privato non si applica il limite prescrittivo dei 30 giorni".
// Fonti: art. 43 c. 4-bis DPR 309/90 (ricetta SSN); art. 45 c. 3-bis riguarda le ricette
// dell'art. 43 (ricalco e SSN c. 4-bis), non la bianca non ripetibile.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
const { farmaciAdempimenti, farmaciRicetta, farmaciClasse, farmaciSezioneStupefacenti } = globalThis;

const esito = (principi, codici) => ({
  ricetta: farmaciRicetta(codici), regimi: codici.map(codice => ({ codice })), classe: farmaciClasse('A'),
  pt: false, stupefacente: farmaciSezioneStupefacenti(principi, codici), dpc: null,
});
const trova = (aa, re) => aa.find(a => re.test(a.testo));

describe('Che ricetta serve?: sez. D dell\'allegato III-bis', () => {
  it.each([['TRAMADOLO CLORIDRATO'], ['CODEINA FOSFATO', 'PARACETAMOLO']])('%s: su SSN 2 medicinali e 30 giorni, su bianca niente limite', (...pp) => {
    const r = trova(farmaciAdempimenti(esito(pp, ['RNR'])), /30 giorni di terapia/);
    expect(r).toBeTruthy();
    expect(r.testo).toMatch(/Su ricetta SSN/);
    expect(r.testo).toMatch(/2 medicinali/);
    expect(r.testo).toMatch(/bianca[^.]*non si applica/);
    expect(r.fonte).toMatch(/art\. 43 c\. 4-bis/);
  });
  it('diazepam fiale (sez. D, non in allegato III-bis): nessuna regola dei 30 giorni', () => {
    expect(trova(farmaciAdempimenti(esito(['DIAZEPAM'], ['RNR'])), /30 giorni di terapia/)).toBeFalsy();
  });
});

describe('prompt: limite dei 30 giorni sulla non ripetibile III-bis solo su SSN', () => {
  it('la regola dell\'art. 45 c. 3-bis esclude la ricetta bianca non a ricalco', () => {
    const riga = html.split('\n').find(r => /oltre i 30 gg di terapia \(art\. 45 c\. 3-bis/.test(r) && /RNR dell'allegato III-bis/.test(r));
    expect(riga).toBeTruthy();
    expect(riga).toMatch(/SSN/);
    expect(riga).toMatch(/bianca[^.]*NON si applica/i);
  });
});

// Riepilogo Federfarma stupefacenti (circ. 280/2014), sez. D: con la posologia, il
// limite dei 30 giorni si controlla solo sulle ricette SSN; "nel caso in cui si
// ravvisassero presunte situazioni di abuso o di uso improprio, anche in relazione alla
// posologia indicata nel foglietto illustrativo [...] occorre segnalare il caso alle
// Autorita' competenti". Scelta dell'utente del 23/12/2026: aggiungerlo per la bianca.
describe('ricetta bianca sez. D III-bis: quantità coerente con la posologia', () => {
  it('Che ricetta serve?: controllo della quantità e segnalazione in caso di sospetto abuso', () => {
    const r = trova(farmaciAdempimenti(esito(['TRAMADOLO CLORIDRATO'], ['RNR'])), /^Su ricetta bianca[^.]*posologia/);
    expect(r).toBeTruthy();
    expect(r.testo).toMatch(/foglietto illustrativo/);
    expect(r.testo).toMatch(/abuso o uso improprio/);
    expect(r.testo).toMatch(/Autorità competenti/);
    expect(r.fonte).toMatch(/Federfarma/);
  });
  it('prompt: sulla bianca "attenzione" se la quantità è incoerente con la posologia, mai errore', () => {
    const riga = html.split('\n').find(r => /RNR dell'allegato III-bis prescritta su ricetta SSN/.test(r));
    expect(riga).toMatch(/BIANCA[^]*posologia[^]*"attenzione"[^]*Autorita' competenti/);
    expect(riga).toMatch(/MAI "errore"/);
  });
});

// UFI, Contramal compresse: "conservazione di una copia della ricetta per 2 anni dalla
// data di spedizione (se non consegnata all'asl per il rimborso)"; documento "per le SOLE
// ricette bianche". Dubbio della prova 8 (23/12/2026): su SSN niente fotocopia.
describe('sez. D dopo il 2009: documento e conservazione 2 anni solo sulla bianca', () => {
  it('le righe di dettaglio del prompt su tramadolo/tapentadolo escludono la ricetta SSN', () => {
    const righe = html.split('\n').filter(r => /tapentadolo/.test(r) && /conservazione 2 anni/i.test(r) && /DOCUMENTO/.test(r) && !/MODULO A RICALCO/.test(r));
    expect(righe.length).toBeGreaterThanOrEqual(2);
    for (const r of righe) expect(r).toMatch(/su ricetta SSN[^.]*(ASL|niente documento)/i);
  });
});
