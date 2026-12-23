import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Correzioni dalla revisione del 02/12/2026 (build 163-165): istruzioni del prompt
// contraddittorie o troppo larghe che portano a falsi "attenzione" o a mancati avvisi.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

function blocco(inizio, fine) {
  const a = html.indexOf(inizio);
  const b = html.indexOf(fine, a + inizio.length);
  expect(a, `manca "${inizio}"`).toBeGreaterThan(-1);
  expect(b, `manca "${fine}"`).toBeGreaterThan(a);
  return html.slice(a, b);
}
const righe = (t) => t.split('\n');
const abrogate = () => blocco('NOTE RECENTEMENTE ABROGATE', 'REGOLE OPERATIVE PER CONTROLLO NOTE AIFA');
const operative = () => blocco('REGOLE OPERATIVE PER CONTROLLO NOTE AIFA', 'FARMACI CHE RICHIEDONO SPECIALISTA');
const specialista = () => blocco('FARMACI CHE RICHIEDONO SPECIALISTA', 'Su ricetta privata (bianca) NON serve PT');

describe('ex Nota 4: il pregabalin per GAD non e\' sotto "NON segnalarle"', () => {
  it('la riga "- Nota 4" delle abrogate non contiene piu\' la regola sul pregabalin GAD', () => {
    const r = righe(abrogate()).find(x => /^- Nota 4\b/.test(x));
    expect(r).toBeTruthy();
    expect(r).not.toMatch(/GAD|ansia generalizzata/i);
  });

  it('le indicazioni SSR Liguria sono un paragrafo a parte che va controllato', () => {
    const r = righe(abrogate()).find(x => /pregabalin[^\n]*(GAD|ansia generalizzata)[^\n]*NON[^\n]*rimborsabil/i.test(x));
    expect(r, 'paragrafo indicazioni SSR assente').toBeTruthy();
    expect(r).not.toMatch(/^- Nota/);
    expect(r).toMatch(/VA controllat|segnalare/i);
  });
});

describe('regola operativa note AIFA: solo note vigenti', () => {
  it('il controllo "serve la nota" vale solo per i farmaci delle note vigenti, non delle abrogate', () => {
    const r = righe(operative()).find(x => /Se non c'e' indicazione di nota/.test(x));
    expect(r).toBeTruthy();
    expect(r).toMatch(/vigenti/i);
    expect(r).toMatch(/NON[^\n]*abrogate/i);
  });

  it('Nota 97 solo nella FANV: anticoagulanti per tromboembolismo venoso senza nota', () => {
    expect(operative()).toMatch(/tromboembolismo venoso[^\n]*(non|NON)[^\n]*nota/i);
  });
});

describe('elenco specialista/PT: anticoagulanti e antidiabetici del MMG', () => {
  it.each([['Antidiabetici'], ['Anticoagulanti']])('riga %s: non segnalare PT o specialista mancante', (k) => {
    const r = righe(specialista()).find(x => x.startsWith(`- ${k}`));
    expect(r).toBeTruthy();
    expect(r).toMatch(/NON segnalare/);
  });
});

describe('Nota 99: regole di validita\' SSN, non quelle della bianca', () => {
  // Aggiornato il 23/12/2026 con l'ok del farmacista: la ricetta SSN ripetibile per i
  // cronici (art. 62 L. 182/2025) non si applica finché manca il decreto attuativo.
  it('la riga rimanda alla validità SSN (30 giorni), non alla ripetibile bianca né ai cronici', () => {
    const r = righe(html).find(x => /^- Nota 99\b/.test(x));
    expect(r).toMatch(/validita' SSN/);
    expect(r).toMatch(/30 gg/);
    expect(r).toMatch(/non le regole della RR bianca/);
    expect(r).not.toMatch(/11 erogazioni|6 mesi e max/);
  });
});

describe('bianca: esempi di farmaci che su SSN richiedono PT', () => {
  it('non cita piu\' i DOAC (Nota 97 senza scheda), cita la ranolazina', () => {
    const r = righe(html).find(x => /NON serve specialista per farmaci che su SSN richiedono PT/.test(x));
    expect(r).toBeTruthy();
    expect(r).not.toMatch(/DOAC/);
    expect(r).toMatch(/ranolazina/i);
  });
});

describe('art. 45 c. 3-bis anche per allegato III-bis su RNR', () => {
  it('regola dei 30 gg nella parte comune delle regole di validita\'', () => {
    const t = blocco("REGOLE VALIDITA':", 'REGOLE POSOLOGIA');
    expect(t).toMatch(/art\. 45 c\. 3-bis[^\n]*allegato III-bis[^\n]*attenzione/i);
  });
});
