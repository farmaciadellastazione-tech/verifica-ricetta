import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../veterinari-core.js';

// Ricette per scorta, antimicrobici riservati all'uomo e sostituzione
// (vademecum Federfarma dic. 2025, circ. 251/2025; Reg. UE 2022/1255).
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const db = JSON.parse(readFileSync(resolve(ROOT, 'veterinari-db.json'), 'utf8'));
const { vetCerca, vetAdempimenti, controlliVeterinari, promptVeterinario } = globalThis;
const oggi = new Date(2027, 0, 20);
const ctrl = (riga, data, scopo, stato = 'da-spedire') =>
  controlliVeterinari({ righe: [riga], ricetta: { formato: 'rev', scopo } }, { db, data, stato, oggi });
const val = (...a) => ctrl(...a).find(c => /Validità/.test(c.campo));
const uomo = (...a) => ctrl(...a).find(c => /Riservato all'uomo/.test(c.campo));
const syn = { farmaco: 'Synulox' }, apo = { farmaco: 'Apoquel' };
const augm = { farmaco: 'Augmentin', principio_attivo: 'amoxicillina/acido clavulanico' };

describe('ricetta per scorta', () => {
  it('ripetibile: 30 giorni, mai 6 mesi', () => {
    expect(val(apo, '10/01/2027', 'scorta')).toMatchObject({ stato: 'info' });
    expect(val(apo, '10/01/2027', 'scorta').note).toMatch(/08\/02\/2027: 30 giorni/);
    expect(val(apo, '21/11/2026', 'scorta')).toMatchObject({ stato: 'errore', bloccante: true });
    expect(val(apo, '21/11/2026', 'proprietario').note).toMatch(/6 mesi/);
  });
  it('antimicrobico: nei 5 giorni va bene, poi verifica su Vetinfo, oltre 30 scaduta', () => {
    for (const r of [syn, augm]) {
      expect(val(r, '19/01/2027', 'scorta').stato, r.farmaco).toBe('info');
      const c = val(r, '10/01/2027', 'scorta');
      expect(c.stato, r.farmaco).toBe('attenzione');
      expect(c.bloccante).toBeFalsy();
      expect(c.note).toMatch(/scorta.*08\/02\/2027.*Vetinfo/);
      expect(val(r, '10/12/2026', 'scorta').note).toMatch(/caduta il 08\/01\/2027/);
    }
    expect(val(syn, '10/12/2026', 'scorta')).toMatchObject({ stato: 'errore', bloccante: true });
  });
  it('proprietario: antimicrobico scaduto dopo 5 giorni, come prima', () => {
    expect(val(syn, '10/01/2027', 'proprietario')).toMatchObject({ stato: 'errore', bloccante: true });
    expect(val(syn, '10/01/2027', undefined)).toMatchObject({ stato: 'errore', bloccante: true });
  });
  it('scopo non leggibile: oltre i 5 giorni verifica, non blocco', () => {
    const c = val(syn, '10/01/2027', 'non_leggibile');
    expect(c.stato).toBe('attenzione');
    expect(c.bloccante).toBeFalsy();
    expect(val(syn, '10/12/2026', 'non_leggibile')).toMatchObject({ stato: 'errore', bloccante: true });
    expect(val(apo, '10/01/2027', 'non_leggibile').note).not.toMatch(/scorta/);
    expect(val(apo, '21/11/2026', 'non_leggibile').note).toMatch(/6 mesi.*scorta.*30 giorni/);
  });
  it('già spedita: indica entrambi i termini, senza errori', () => {
    const c = val(syn, '10/01/2027', 'scorta', 'gia-spedita');
    expect(c.stato).toBe('info');
    expect(c.note).toMatch(/14\/01\/2027.*08\/02\/2027.*Vetinfo/);
    expect(val(syn, '10/01/2027', 'proprietario', 'gia-spedita').note).not.toMatch(/scorta/);
  });
  it('data mancante o futura: resta l\'avviso sulla data', () => {
    expect(val(syn, '', 'scorta').note).toMatch(/non letta/);
    expect(val(syn, '25/01/2027', 'scorta').note).toMatch(/futuro/);
  });
});

describe('antimicrobici riservati all\'uomo (Reg. UE 2022/1255)', () => {
  it('bloccati in ogni caso, anche per scorta, senza "spedibile"', () => {
    for (const pa of ['meropenem', 'imipenem/cilastatina', 'piperacillina/tazobactam', 'temocillina', 'ceftobiprolo', 'ceftarolina fosamil',
      'ceftazidima/avibactam', 'ceftolozano + tazobactam', 'cefiderocol', 'aztreonam', 'fosfomicina trometamolo', 'vancomicina', 'teicoplanina', 'dalbavancina',
      'daptomicina', 'linezolid', 'tedizolid', 'fidaxomicina', 'tigeciclina', 'eravaciclina', 'oseltamivir', 'zanamivir', 'amantadina cloridrato', 'ribavirina', 'nitazoxanide']) {
      for (const scopo of ['proprietario', 'scorta']) {
        const r = { farmaco: 'Umano', principio_attivo: pa };
        expect(uomo(r, '19/01/2027', scopo), pa).toMatchObject({ stato: 'errore', bloccante: true });
        expect(ctrl(r, '19/01/2027', scopo).some(c => /Spedibile/.test(c.note)), pa).toBe(false);
      }
    }
  });
  it('riconosciuti anche dal solo nome commerciale', () => {
    for (const farmaco of ['Monuril 3 g', 'Merrem', 'Tamiflu', 'Zyvoxid']) expect(uomo({ farmaco }, '19/01/2027', 'proprietario'), farmaco).toBeTruthy();
  });
  it('non tocca gli altri farmaci', () => {
    for (const pa of ['amoxicillina/acido clavulanico', 'ampicillina/sulbactam', 'cefalexina', 'ceftriaxone', 'ceftazidima', 'azitromicina', 'doxiciclina',
      'marbofloxacina', 'metronidazolo', 'aciclovir', 'colistina', 'memantina', 'rivaroxaban', 'furosemide']) {
      expect(uomo({ farmaco: 'Umano', principio_attivo: pa }, '19/01/2027', 'proprietario'), pa).toBeUndefined();
    }
  });
  it('nessun medicinale del prontuario veterinario risulta riservato all\'uomo', () => {
    const principi = [...db.principi, ...new Set(db.prodotti.map(p => p[0]))]; // sostanze e nomi commerciali
    expect(principi.length).toBeGreaterThan(4000);
    for (const pa of principi) expect(uomo({ farmaco: 'Zzz', principio_attivo: pa }, '19/01/2027', 'proprietario'), pa).toBeUndefined();
  });
});

describe('testi', () => {
  const testo = n => vetAdempimenti(vetCerca(n, db).prodotti[0]).map(a => a.testo).join('\n');
  it('voce 3: differenza tra proprietario e scorta', () => {
    expect(testo('apoquel')).toMatch(/scorta.*30 giorni/);
    expect(testo('apoquel')).not.toMatch(/scorta.*Vetinfo/);
    expect(testo('synulox')).toMatch(/scorta.*30 giorni.*Vetinfo/);
  });
  it('sostituzione: elenco ministeriale e identico fuori elenco', () => {
    expect(testo('apoquel')).toMatch(/equivalente.*elenco.*identico/);
  });
  it('prompt: come riconoscere la scorta, riservati all\'uomo al sistema', () => {
    const p = promptVeterinario({ isPre: true, requisiti: '' });
    expect(p).toMatch(/"scopo".*"scorta" solo se/s);
    expect(p).toMatch(/riservati all'uomo/);
  });
});

describe('dalla revisione del codice', () => {
  const merrem = { farmaco: 'Merrem', principio_attivo: 'meropenem' };
  const blocco = cc => cc.find(c => /Riservato all'uomo/.test(c.campo));
  const senza = (r, opz) => controlliVeterinari({ righe: r, ricetta: { formato: 'rev', scopo: 'proprietario' } }, { data: '19/01/2027', stato: 'da-spedire', oggi, db, ...opz });
  it('prontuario non caricato: il divieto si controlla lo stesso', () => {
    const cc = senza([merrem], { db: null });
    expect(blocco(cc)).toMatchObject({ stato: 'errore', bloccante: true });
    expect(cc.some(c => /Dati non caricati/.test(c.note))).toBe(true);
    expect(blocco(senza([syn], { db: null }))).toBeUndefined();
  });
  it('nome umano riservato scritto dal farmacista: conta anche se la foto è letta male', () => {
    for (const righe of [[{ farmaco: 'Merem' }], [{ farmaco: 'Merem' }, apo], []]) {
      const cc = senza(righe, { farmacoScritto: 'Merrem' });
      expect(blocco(cc)).toBeTruthy();
      expect(cc.filter(c => /Riservato all'uomo/.test(c.campo))).toHaveLength(1);
    }
    expect(senza([merrem], { farmacoScritto: 'Merrem' }).filter(c => /Riservato all'uomo/.test(c.campo))).toHaveLength(1);
  });
  it('altri nomi commerciali riservati', () => {
    for (const farmaco of ['Vancocina', 'Zavicefta', 'Cubicin', 'Zerbaxa', 'Fetcroja', 'Xydalba', 'Xofluza', 'Lagevrio']) expect(blocco(senza([{ farmaco }])), farmaco).toBeTruthy();
  });
  it('farmaco umano senza principio attivo: ricorda di controllare il divieto', () => {
    const nota = r => senza([r]).find(c => /non veterinario/.test(c.campo)).note;
    expect(nota({ farmaco: 'Xyzumab' })).toMatch(/riservato all'uomo/);
    expect(nota({ farmaco: 'Lasix', principio_attivo: 'furosemide' })).not.toMatch(/riservato all'uomo/);
  });
  it('confezioni con durate diverse e scopo non leggibile: avviso sulla scorta', () => {
    const r = { farmaco: 'PESTIGON SOLUZIONE SPOT ON' };
    expect(val(r, '10/12/2026', 'non_leggibile').note).toMatch(/scorta.*30 giorni/);
    expect(val(r, '19/01/2027', 'non_leggibile').note).not.toMatch(/scorta/);
  });
  it('farmaco vietato: nessuna voce dice che può valere', () => {
    for (const scopo of ['scorta', 'non_leggibile']) for (const d of ['10/01/2027', '19/01/2027']) {
      expect(ctrl(merrem, d, scopo).some(c => /può valere|Spedibile/.test(c.note)), `${scopo} ${d}`).toBe(false);
    }
  });
});
