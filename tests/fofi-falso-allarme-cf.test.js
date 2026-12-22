import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { cercaVoci, nomeFarmacoLetto } from '../fofi-match.js';

// Caso reale del 22/12/2026 (screenshot su Drive): ricetta bianca di Brufecod,
// medico Armando Fazio. Gemini ha scritto tra i farmaci "Brufecod 1 scatola
// identificato correttamente." e la sola parola "identificato" ha agganciato
// la circ. 16151 (smarrimento ricettario ASL Teramo, Dr. Passamonti).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leggi = f => readFileSync(resolve(ROOT, f), 'utf8');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(leggi('fofi-db.js') + ';globalThis.FOFI_DB = FOFI_DB;', ctx);
const DB = ctx.FOFI_DB;
const html = leggi('index.html');

describe('falso allarme FOFI su parole generiche (Brufecod / Armando Fazio)', () => {
  it('il commento di Gemini non aggancia la 16151', () => {
    expect(cercaVoci(['Armando Fazio', 'Brufecod 1 scatola identificato correttamente.', 'Brufecod'], DB).totale).toBe(0);
  });

  it('dei farmaci letti dalla foto conta il nome, prima del primo numero', () => {
    expect(nomeFarmacoLetto('Brufecod 1 scatola identificato correttamente.')).toBe('Brufecod');
    expect(nomeFarmacoLetto('Tachipirina 1000 mg compresse')).toBe('Tachipirina');
    expect(nomeFarmacoLetto('Co-Efferalgan')).toBe('Co-Efferalgan');
    expect(nomeFarmacoLetto('  ')).toBe('');
  });

  it('index.html usa il nome del farmaco per il confronto (con fofi-match.js vecchio, il testo intero)', () => {
    expect(html).toMatch(/typeof nomeFarmacoLetto === 'function'/);
  });

  it('i medici segnalati restano trovati (la 16151 per Passamonti)', () => {
    const r = cercaVoci(['Mauro Passamonti'], DB);
    expect(r.voci.map(v => v.rec.n)).toContain(16151);
  });
});

// Paziente: su ricetta bianca (anche stupefacenti non a ricalco) basta nome e
// cognome OPPURE codice fiscale (Guida pratica FOFI; art. 89 D.Lgs. 219/2006);
// su SSN il CF e' obbligatorio; sul ricalco cognome e nome (art. 43 DPR 309/90).
describe('prompt — paziente: nome e cognome oppure codice fiscale', () => {
  const regola = (html.match(/PAZIENTE: NOME E COGNOME OPPURE CODICE FISCALE[^\n]*/) || [''])[0];
  it('la regola e\' nella parte generale (PRE e POST)', () => {
    const a = html.indexOf("PRIORITA' DEI DATI (regola GENERALE");
    const b = html.indexOf('PAZIENTE: NOME E COGNOME OPPURE CODICE FISCALE');
    const c = html.indexOf("ADEMPIMENTI POST-SPEDIZIONE - REGOLA SPECIFICA");
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThan(c);
  });
  it('bianca: CF mancante con nome e cognome presenti non e\' errore, anche se dichiarato ASSENTE', () => {
    expect(regola).toMatch(/bianca/);
    expect(regola).toMatch(/ASSENTE/);
    expect(regola).toMatch(/MAI "errore"/);
    expect(regola).toMatch(/entrambi/);
  });
  it('SSN: CF obbligatorio; ricalco: cognome e nome', () => {
    expect(regola).toMatch(/SSN[^.]*obbligatorio/);
    expect(regola).toMatch(/ricalco[^.]*cognome e nome/);
  });
});

// Revisione 22/12/2026: tagliare al primo numero perdeva nomi e marchi veri.
describe('revisione: nomeFarmacoLetto non perde il farmaco', () => {
  it('quantità prima del nome', () => {
    expect(nomeFarmacoLetto('1 scatola di Brufecod')).toBe('Brufecod');
    expect(nomeFarmacoLetto('2x Tavor 2,5mg')).toBe('Tavor');
    expect(nomeFarmacoLetto('N. 2 Rivotril')).toBe('Rivotril');
  });
  it('marchio dopo il dosaggio', () => {
    expect(nomeFarmacoLetto('Ossicodone 10 mg (Oxycontin)')).toBe('Ossicodone Oxycontin');
    expect(nomeFarmacoLetto('Paracetamolo/codeina 500/30 mg Brufecod')).toBe('Paracetamolo/codeina Brufecod');
  });
  it('se non resta niente, il testo intero', () => {
    expect(nomeFarmacoLetto('100 mg')).toBe('100 mg');
  });
  it('il marchio dopo il dosaggio aggancia la circolare che lo cita', () => {
    const rec = DB.find(r => (r.f || []).some(f => /^[A-Za-z]{5,}$/.test(f)));
    const marchio = rec.f.find(f => /^[A-Za-z]{5,}$/.test(f));
    const nome = nomeFarmacoLetto(`Principio 10 mg (${marchio[0].toUpperCase()}${marchio.slice(1).toLowerCase()})`);
    expect(cercaVoci([nome], DB, Infinity).voci.map(v => v.rec)).toContain(rec);
  });
});

describe('revisione: le regole su "ASSENTE" non contraddicono quella del paziente', () => {
  it('le due righe "ASSENTE -> errore" fanno eccezione per il CF su ricetta bianca', () => {
    const riga1 = (html.match(/- Nome paziente e CF paziente nel form sono select[^\n]*/) || [''])[0];
    const riga2 = (html.match(/  \* "ASSENTE" -> stato "errore" con nota "campo dichiarato assente dal farmacista"[^\n]*/) || [''])[0];
    expect(riga1).toMatch(/eccezione: il CF su ricetta bianca[^)]*vedi la regola PAZIENTE/);
    expect(riga2).toMatch(/eccezione: il CF su ricetta bianca[^)]*vedi la regola PAZIENTE/);
  });
});
