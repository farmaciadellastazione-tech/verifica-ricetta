import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canaleEnoxaparina, isEnoxaparina, parseDataRicetta } from '../canale-eparine.js';

// Regole: circ. FF.Lig 0100 del 23/10/2026 (+ nota Regione Liguria
// Prot-2026-0524156) e FF.Lig 0105 del 13/11/2026.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('isEnoxaparina — riconosce i medicinali interessati', () => {
  it('principio attivo e marchi citati dalla circolare', () => {
    for (const f of ['Enoxaparina', 'ENOXAPARINA SODICA 4000 UI', 'Inhixa', 'CLEXANE', 'Clexane T', 'Ghemaxan', 'Rovinadil', 'Enoxaparina Rovi'])
      expect(isEnoxaparina(f)).toBe(true);
  });

  it('altre eparine e farmaci non c\'entrano', () => {
    for (const f of ['Fraxiparina', 'Fragmin', 'Fluxum', 'Arixtra', 'eparina sodica', 'Tachipirina', 'Seleparina', '', null])
      expect(isEnoxaparina(f)).toBe(false);
  });
});

describe('parseDataRicetta — formati accettati', () => {
  it('ISO del campo data del modulo', () => {
    expect(parseDataRicetta('2026-11-15')).toBe(20261115);
  });

  it('formato italiano letto dalla foto', () => {
    expect(parseDataRicetta('16/11/2026')).toBe(20261116);
    expect(parseDataRicetta('3-12-2026')).toBe(20261203);
    expect(parseDataRicetta('16.11.26')).toBe(20261116);
  });

  it('date assenti o non valide → null', () => {
    for (const d of ['', null, undefined, 'illeggibile', '32/11/2026', '16/13/2026'])
      expect(parseDataRicetta(d)).toBeNull();
  });
});

describe('canaleEnoxaparina — decisione del canale', () => {
  const base = { tipo: 'ssn', farmaci: ['Inhixa 4000 UI'] };

  it('nessuna enoxaparina → null (niente riquadro)', () => {
    expect(canaleEnoxaparina({ ...base, farmaci: ['Fraxiparina'], data: '20/11/2026', siglaDpc: 'presente' })).toBeNull();
  });

  it('ricetta bianca o non SSN → null (vendita privata, il canale non si pone)', () => {
    expect(canaleEnoxaparina({ ...base, tipo: 'bianca', data: '20/11/2026', siglaDpc: 'assente' })).toBeNull();
    expect(canaleEnoxaparina({ ...base, tipo: 'veterinaria', data: '20/11/2026' })).toBeNull();
  });

  it('redatta fino al 15/11/2026 → DPC anche senza sigla', () => {
    for (const siglaDpc of ['presente', 'assente', 'non_visibile', undefined]) {
      const r = canaleEnoxaparina({ ...base, data: '15/11/2026', siglaDpc });
      expect(r.canale).toBe('DPC');
      expect(r.motivo).toMatch(/15\/11\/2026/);
    }
    expect(canaleEnoxaparina({ ...base, data: '2026-10-30', siglaDpc: 'assente' }).canale).toBe('DPC');
  });

  it('dal 16/11/2026 con sigla DPC nel campo note → DPC', () => {
    expect(canaleEnoxaparina({ ...base, data: '16/11/2026', siglaDpc: 'presente' }).canale).toBe('DPC');
  });

  it('dal 16/11/2026 con campo note visibile e senza sigla → CONVENZIONATA', () => {
    const r = canaleEnoxaparina({ ...base, data: '16/11/2026', siglaDpc: 'assente' });
    expect(r.canale).toBe('CONVENZIONATA');
    expect(r.motivo).toMatch(/ticket/i);
  });

  it('dal 16/11/2026 con campo note non visibile → DA_VERIFICARE a video', () => {
    for (const siglaDpc of ['non_visibile', undefined, '', 'boh']) {
      const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc });
      expect(r.canale).toBe('DA_VERIFICARE');
      expect(r.motivo).toMatch(/a video/i);
    }
  });

  it('campo note non visibile: indica dove guardare (riquadro a destra, DEM stampata/PDF o ricetta rossa)', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'non_visibile' });
    expect(r.motivo).toMatch(/a destra/i);
    expect(r.motivo).toMatch(/PDF/);
    expect(r.motivo).toMatch(/rossa/i);
    expect(r.motivo).toMatch(/nota AIFA/i);
    expect(r.motivo).toMatch(/colonna NOTA/);
  });

  it('sigla non visibile: dice di cercarla anche accanto o sotto la riga del farmaco (circ. 0107)', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'non_visibile' });
    expect(r.motivo).toMatch(/sotto la riga del farmaco/i);
    expect(r.motivo).toMatch(/contiene farmaci in DPC/i);
  });

  it('data non leggibile: dice di cercare la sigla anche sotto la riga del farmaco, non solo nel campo note', () => {
    const r = canaleEnoxaparina({ ...base, data: '', siglaDpc: 'non_visibile' });
    expect(r.motivo).toMatch(/sotto la riga del farmaco/i);
  });

  it('ogni messaggio dice che conta solo la sigla della riga dell\'enoxaparina', () => {
    for (const [data, siglaDpc] of [['', 'presente'], ['20/11/2026', 'assente'], ['20/11/2026', 'non_visibile']]) {
      const r = canaleEnoxaparina({ ...base, data, siglaDpc });
      expect(r.motivo).toMatch(/riga dell'enoxaparina/i);
    }
  });

  it('sigla presente (dal 16/11): anche il messaggio DPC parla della riga dell\'enoxaparina', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'presente' });
    expect(r.canale).toBe('DPC');
    expect(r.motivo).toMatch(/riga dell'enoxaparina/i);
  });

  it('non verificabile: il messaggio copre anche righe discordanti e riga assente dalla foto', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'non_visibile' });
    expect(r.motivo).toMatch(/righe di enoxaparina/i);
    expect(r.motivo).toMatch(/non compare nella foto/i);
  });

  it('sigla assente: il messaggio parla della sigla sulla ricetta, non solo del campo note', () => {
    const r = canaleEnoxaparina({ ...base, data: '20/11/2026', siglaDpc: 'assente' });
    expect(r.motivo).toMatch(/sulla ricetta/i);
  });

  it('data non leggibile → DA_VERIFICARE, si chiede di controllare la data', () => {
    const r = canaleEnoxaparina({ ...base, data: '', siglaDpc: 'presente' });
    expect(r.canale).toBe('DA_VERIFICARE');
    expect(r.motivo).toMatch(/data/i);
  });

  it('marchio prescritto → non sostituibile (biosimilare)', () => {
    const r = canaleEnoxaparina({ ...base, farmaci: ['Clexane 6000 UI'], data: '20/11/2026', siglaDpc: 'presente' });
    expect(r.sostituzione).toMatch(/non sostituibile/i);
  });

  it('solo principio attivo → il farmacista può scegliere il medicinale', () => {
    const r = canaleEnoxaparina({ ...base, farmaci: ['Enoxaparina 4000 UI'], data: '20/11/2026', siglaDpc: 'presente' });
    expect(r.sostituzione).toMatch(/può fornire/i);
  });

  it('enoxaparina tra più farmaci: basta che ci sia', () => {
    const r = canaleEnoxaparina({ ...base, farmaci: ['Tachipirina', 'Ghemaxan'], data: '20/11/2026', siglaDpc: 'assente' });
    expect(r.canale).toBe('CONVENZIONATA');
  });
});

describe('caricamento nell\'app', () => {
  it('index.html include canale-eparine.js e sw.js lo mette in cache', () => {
    expect(readFileSync(resolve(ROOT, 'index.html'), 'utf8')).toMatch(/<script src="canale-eparine\.js"><\/script>/);
    expect(readFileSync(resolve(ROOT, 'sw.js'), 'utf8')).toMatch(/'\.\/canale-eparine\.js'/);
  });

  it('il prompt dice a Gemini che il campo note è il riquadro a destra, su DEM (stampa/PDF) e rossa', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/a destra/i);
    expect(riga).toMatch(/PDF/);
    expect(riga).toMatch(/rossa/i);
  });

  it('il prompt indica le caselle della nota AIFA (NOTA CUF) e che "DPC" lì non è una nota AIFA errata', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const riga = html.split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/NOTA CUF/);
    expect(riga).toMatch(/non e' una nota AIFA/i);
    // anche le regole operative sulle note AIFA devono escludere la sigla DPC
    const regole = html.slice(html.indexOf('REGOLE OPERATIVE PER CONTROLLO NOTE AIFA'), html.indexOf('FARMACI CHE RICHIEDONO SPECIALISTA'));
    expect(regole).toMatch(/"DPC"/);
  });

  // circ. FF.Lig 0107 del 18/11/2026: la sigla DPC puo' stare in coda alla riga
  // del farmaco, a capo sotto la riga (caso reale sfuggito il 1/12/2026) o nella
  // colonna NOTA; la scritta stampata "contiene farmaci in DPC..." non conta.
  it('il prompt cerca la sigla DPC anche in coda o sotto la riga del farmaco (circ. 0107)', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/0107/);
    expect(riga).toMatch(/in coda alla riga del farmaco/i);
    expect(riga).toMatch(/a capo/i);
    expect(riga).toMatch(/INHIXA\*6SIR 4000UI 0\.4ML/);
  });

  // code review 1/12/2026: un "DPC" accanto a un ALTRO farmaco non deve mandare
  // l'enoxaparina in DPC (nota_dpc e' un solo valore per tutta la ricetta).
  it('il prompt conta solo la sigla DPC della riga dell\'enoxaparina, non quella di altri farmaci', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/riga dell'enoxaparina/i);
    expect(riga).toMatch(/altro farmaco/i);
  });

  // code review 1/12/2026 (build 145): nota_dpc e' un solo valore per la ricetta.
  it('il prompt chiede "non_visibile" se le righe di enoxaparina non concordano o se nella foto non c\'e\' la riga', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/piu' righe di enoxaparina[^.]*non_visibile/i);
    expect(riga).toMatch(/nessuna riga di enoxaparina[^.]*non_visibile/i);
  });

  it('il prompt mette i casi "non_visibile" (righe discordanti, nessuna riga) PRIMA di presente/assente', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    const iDiscordanti = riga.search(/piu' righe di enoxaparina/i);
    const iPresente = riga.indexOf('-> "presente"');
    expect(iDiscordanti).toBeGreaterThan(-1);
    expect(iPresente).toBeGreaterThan(-1);
    expect(iDiscordanti).toBeLessThan(iPresente);
    expect(riga).toMatch(/prevalgono/i);
  });

  it('le regole SSN sulle note AIFA ammettono la sigla DPC anche in coda o sotto la riga', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const regole = html.slice(html.indexOf('REGOLE OPERATIVE PER CONTROLLO NOTE AIFA'), html.indexOf('FARMACI CHE RICHIEDONO SPECIALISTA'));
    expect(regole).toMatch(/"DPC"[^\n]*sotto la riga/);
  });

  it('il prompt ignora la scritta "contiene farmaci in DPC nella regione di prescrizione"', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/contiene farmaci in DPC nella regione di prescrizione/i);
    expect(riga).toMatch(/NON e' la sigla/i);
  });

  it('il prompt descrive il promemoria DEM (colonna NOTA dopo QTA, "---" = vuota) e le caselle barrate con # sulla rossa', () => {
    const riga = readFileSync(resolve(ROOT, 'index.html'), 'utf8').split('\n').find(l => l.startsWith('- ENOXAPARINA'));
    expect(riga).toMatch(/QTA/);
    expect(riga).toMatch(/"---"/);
    expect(riga).toMatch(/# # #/);
  });
});
