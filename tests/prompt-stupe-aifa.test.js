import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Scansione delle circolari Federfarma SP 2022-2026 su note AIFA e stupefacenti
// (02/12/2026). Ogni test cita la circolare da cui viene la regola.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');

function blocco(inizio, fine) {
  const a = html.indexOf(inizio);
  const b = html.indexOf(fine, a + inizio.length);
  expect(a, `manca "${inizio}"`).toBeGreaterThan(-1);
  expect(b, `manca "${fine}" dopo "${inizio}"`).toBeGreaterThan(a);
  return html.slice(a, b);
}

const noteSsn = () => blocco('NOTE AIFA E PIANI TERAPEUTICI', 'Su ricetta privata (bianca) NON serve PT');
const vigenti = () => blocco('NOTE AIFA E PIANI TERAPEUTICI', 'NOTE RECENTEMENTE ABROGATE');
const abrogate = () => blocco('NOTE RECENTEMENTE ABROGATE', 'REGOLE OPERATIVE PER CONTROLLO NOTE AIFA');
const specialista = () => blocco('FARMACI CHE RICHIEDONO SPECIALISTA', 'Su ricetta privata (bianca) NON serve PT');
const bianca = () => blocco('bianca: `Requisiti ricetta bianca privata', 'stupefacenti: `Requisiti ricetta stupefacenti');
const ricalco = () => blocco('stupefacenti: `Requisiti ricetta stupefacenti', 'veterinaria: `');

describe('prompt — note AIFA abrogate (circ. 165, 193, 229)', () => {
  it.each([
    ['2', '07/08/2025'],
    ['41', '07/08/2025'],
    ['92', '04/10/2025'],
    ['8', '18/11/2025'],
    ['101', '18/11/2025'],
  ])('Nota %s tra le abrogate, con la data (%s)', (n, data) => {
    const t = abrogate();
    expect(t).toMatch(new RegExp(`Nota ${n}\\b`));
    expect(t).toContain(data);
  });

  it('calcitonina (ex Nota 41) passata in classe C', () => {
    expect(abrogate()).toMatch(/calcitonina[^\n]*classe C/i);
  });
});

describe('prompt — ex Nota 4 (Nota Regione Liguria 0508231 del 28/10/2025)', () => {
  it('indicazioni rimborsate e pregabalin per ansia generalizzata non rimborsabile', () => {
    const t = abrogate();
    expect(t).toMatch(/28\/10\/2025/);
    expect(t).toMatch(/pregabalin[^\n]*(GAD|ansia generalizzata)[^\n]*NON[^\n]*rimborsabil/i);
    expect(t).toMatch(/gabapentin[^\n]*epilessia/i);
    expect(t).toMatch(/duloxetina[^\n]*depressi/i);
  });

  it('nessun "piano terapeutico del centro algologico" per fibromialgia (senza fonte)', () => {
    expect(html).not.toMatch(/fibromialgia[^\n]*centro algologico/i);
    expect(html).not.toMatch(/centro algologico[^\n]*fibromialgia/i);
  });
});

describe('prompt — note AIFA vigenti aggiornate', () => {
  it('Nota 97 (NAO/AVK in FANV): scheda abolita dal 09/07/2026 (circ. 151/2026)', () => {
    const t = vigenti();
    expect(t).toMatch(/Nota 97/);
    expect(t).toMatch(/Nota 97[^\n]*apixaban[^\n]*09\/07\/2026/i);
  });

  it('Nota 99 (BPCO): scheda delle triplici abolita, triplici RR dal 09/07/2026', () => {
    const t = vigenti();
    expect(t).toMatch(/Nota 99[^\n]*BPCO[^\n]*09\/07\/2026/);
    expect(t).toMatch(/Nota 99[^\n]*LAMA\+LABA\+ICS[^\n]*RR\b/);
  });

  it('Nota 100: scheda solo per GLP-1 e tirzepatide, non per SGLT2/DPP4 (circ. 149/2025)', () => {
    const riga = vigenti().split('\n').find(r => /^- Nota 100\b/.test(r));
    expect(riga, 'riga "- Nota 100" assente').toBeTruthy();
    expect(riga).toMatch(/tirzepatide/);
    expect(riga).toMatch(/SGLT2[^.]*DPP4[^.]*(senza|non serve|non richiede)[^.]*scheda/i);
    expect(riga).toMatch(/medic[oi] di medicina generale|MMG/);
  });

  it('Nota 79 include abaloparatide (Eladynos), circ. 041/2025', () => {
    expect(vigenti()).toMatch(/Nota 79[^\n]*abaloparatide/i);
  });

  it('Nota 51 (analoghi LHRH) include linzagolix (Yselty), circ. 277/2024', () => {
    expect(vigenti()).toMatch(/Nota 51[^\n]*linzagolix/i);
  });

  it('Nota 74 (infertilita\'): limite di eta\' della donna 46 anni dal 09/07/2026', () => {
    expect(vigenti()).toMatch(/Nota 74[^\n]*46 anni/);
  });

  it('elenco specialista/PT senza le vecchie regole per GLP-1/SGLT2 e DOAC', () => {
    const t = specialista();
    expect(t).not.toMatch(/SGLT2-i\): diabetologo \+ PT/);
    expect(t).not.toMatch(/edoxaban\): cardiologo\/ematologo \+ PT/);
  });

  it('resta l\'elenco delle note non applicabili su bianca', () => {
    expect(noteSsn()).toBeTruthy();
    expect(html).toMatch(/note AIFA \(N01, 13, 75, 79, 87, 96, ecc\.\)/);
  });
});

describe('prompt — stupefacenti', () => {
  it('CBD orale da estratti di cannabis in Tabella Medicinali sez. B; Epidyolex no (circ. 181/2026)', () => {
    const t = bianca();
    expect(t).toMatch(/cannabidiolo[^\n]*estratti[^\n]*Sez\. B/i);
    expect(t).toMatch(/Epidyolex[^\n]*NON[^\n]*stupefacent/i);
  });

  it('vigilanza sulle ricette bianche cartacee di oppioidi/benzo: fotocopie (decalogo fentanyl)', () => {
    const t = bianca();
    expect(t).toMatch(/fotocopi/i);
    expect(t).toMatch(/fentan/i);
    expect(t).toMatch(/23\/01\/2026|DGDMF/);
  });

  it('Suboxone (buprenorfina+naloxone) non piu\' in commercio: fuori dall\'elenco esempi', () => {
    expect(html).not.toMatch(/Suboxone/i);
  });

  it('art. 45 c. 3-bis: oltre 30 gg di terapia si consegnano 30 gg e si avvisa il medico', () => {
    expect(ricalco()).toMatch(/art\. 45 c\. 3-bis[^\n]*30 (gg|giorni)[^\n]*(avvis|comunica)[^\n]*medico/i);
  });
});
