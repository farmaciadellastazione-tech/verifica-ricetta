import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../veterinari-core.js';

// Casi trovati dalla revisione del codice (02/01/2027), sui dati veri del Ministero.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leggi = f => readFileSync(resolve(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const db = JSON.parse(leggi('veterinari-db.json'));
const { vetCerca, vetDurata, vetRiservato, vetAdempimenti, controlliVeterinari } = globalThis;
const oggi = new Date(2027, 0, 20);
const ctrl = (righe, { data = '18/01/2027', stato = 'da-spedire', ...r } = {}, opz = {}) =>
  controlliVeterinari({ righe, ricetta: {}, ...r }, { db, data, stato, oggi, ...opz });
const di = (cc, re) => cc.find(c => re.test(c.campo));
const primo = n => vetCerca(n, db).prodotti[0];

describe('validità', () => {
  it('antibiotici senza codice ATC: 5 giorni', () => {
    for (const p of vetCerca('stabox', db).prodotti) expect(vetDurata(p)).toBe('5g');
    for (const p of vetCerca('rilexine', db).prodotti) expect(vetDurata(p)).toBe('5g');
  });
  it('antibiotici umani in deroga, anche con altra grafia', () => {
    for (const pa of ['cefalexina', 'azitromicina', 'ciprofloxacina', 'amoxicillina/acido clavulanico', 'fosfomicina']) {
      expect(di(ctrl([{ farmaco: 'Umano', principio_attivo: pa }], { data: '05/01/2027' }), /Validità/).note, pa).toMatch(/5 giorni/);
    }
    for (const pa of ['furosemide', 'sulfasalazina', 'morfina solfato', 'mitomicina']) {
      expect(di(ctrl([{ farmaco: 'Umano', principio_attivo: pa }], { data: '05/01/2027' }), /Validità/), pa).toMatchObject({ stato: 'info' });
    }
  });
  it('principio attivo sconosciuto oltre i 5 giorni: da verificare', () => {
    expect(di(ctrl([{ farmaco: 'Xyzumab' }], { data: '05/01/2027' }), /Validità/)).toMatchObject({ stato: 'attenzione' });
    expect(di(ctrl([{ farmaco: 'Xyzumab' }], { data: '19/01/2027' }), /Validità/).stato).toBe('info');
  });
  it('durate diverse tra confezioni: oltre la più lunga è scaduta', () => {
    expect(di(ctrl([{ farmaco: 'Metacam' }], { data: '10/01/2026' }), /Validità/).stato).toMatch(/errore|attenzione/);
    expect(di(ctrl([{ farmaco: 'Metacam' }], { data: '10/01/2026' }), /Validità/).note).toMatch(/[Ss]caduta/);
    expect(di(ctrl([{ farmaco: 'Metacam' }], { data: '' }), /Validità/).note).toMatch(/non letta/);
  });
});

describe('riconoscimento del farmaco', () => {
  it('nome generico senza AIC: non dà per certo che sia il veterinario', () => {
    const v = di(ctrl([{ farmaco: 'Prednisolone', principio_attivo: 'prednisolone' }], { data: '10/12/2026' }), /Validità/);
    expect(v.bloccante).toBeUndefined();
    expect(v.note).toMatch(/30 giorni/);
  });
  it('AIC umano leggibile: mai scambiato per il veterinario con lo stesso nome', () => {
    const c = ctrl([{ farmaco: 'Meloxicam', aic: '037123456', principio_attivo: 'meloxicam' }], { data: '01/11/2026' });
    expect(c.some(x => x.bloccante)).toBe(false);
    expect(di(c, /non veterinario/)).toBeTruthy();
  });
  it('nomi che iniziano con una lettera', () => {
    expect(di(ctrl([{ farmaco: 'K-Flox 100 mg/ml' }], { data: '10/01/2027' }), /Validità/)).toMatchObject({ bloccante: true });
    expect(di(ctrl([{ farmaco: 'P.G. 600' }]), /non veterinario/)).toBeUndefined();
  });
  it('il nome corretto dal farmacista prevale su quello letto male', () => {
    const c = ctrl([{ farmaco: 'Sinulox' }], { data: '10/01/2027' }, { farmacoScritto: 'Synulox' });
    expect(di(c, /Validità/)).toMatchObject({ stato: 'errore' });
    expect(di(c, /non veterinario/)).toBeUndefined();
  });
  it('un testo che non è un farmaco non cancella la riga letta', () => {
    expect(di(ctrl([{ farmaco: 'Synulox' }], {}, { farmacoScritto: 'Leggibile sulla ricetta' }), /Synulox/)).toBeTruthy();
  });
  it('ricerca con dosaggio attaccato', () => {
    expect(vetCerca('synulox 50mg', db).totale).toBe(vetCerca('synulox 50 mg', db).totale);
    expect(vetCerca('synulox 50mg', db).totale).toBeGreaterThan(0);
  });
});

describe('riservati e stupefacenti', () => {
  it('riservato solo se lo è la detenzione o l\'uso intero', () => {
    for (const n of ['depo-medrol vet', 'estrumate', 'cevaprost', 'alfadexx', 'regumate equini']) expect(vetRiservato(primo(n)), n).toBe(false);
    for (const n of ['recudon', 'sedator', 'dormazolam', 'apovomin']) expect(vetCerca(n, db).prodotti.some(vetRiservato), n).toBe(true);
    expect(JSON.stringify(vetAdempimenti(primo('estrumate')))).toMatch(/abortive/);
  });
  it('sostanza stupefacente senza sezione nei dati: da verificare', () => {
    for (const n of ['Phenocoat', 'Butorvet', 'Tramcoat']) {
      expect(di(ctrl([{ farmaco: n }]), /Stupefacente/), n).toMatchObject({ stato: 'attenzione' });
      expect(JSON.stringify(vetAdempimenti(primo(n))), n).toMatch(/registro/);
    }
    expect(di(ctrl([{ farmaco: 'Contramal', principio_attivo: 'tramadolo' }]), /Stupefacente/)).toBeTruthy();
    expect(di(ctrl([{ farmaco: 'Synulox' }]), /Stupefacente/)).toBeUndefined();
  });
});

describe('formato e verdetto', () => {
  it('ricalco per un farmaco fuori dalla sez. A', () => {
    expect(di(ctrl([{ farmaco: 'Synulox' }], { ricetta: { formato: 'ricalco' } }), /Formato/)).toBeTruthy();
  });
  it('"non necessaria" smentito dal prontuario', () => {
    expect(di(ctrl([{ farmaco: 'Apoquel' }], { verdetto: 'NON_NECESSARIA' }), /Ricetta necessaria/).stato).toBe('attenzione');
    expect(leggi('index.html')).toMatch(/r\.verdetto === 'NON_NECESSARIA' && tipoSelezionato === 'veterinaria'/);
  });
});

describe('farmaci.html', () => {
  it('una nuova ricerca dimentica subito la precedente', () => {
    expect(leggi('farmaci.html')).toMatch(/const n = \+\+richiestaN;\n  ricerca = null;/);
    expect(leggi('farmaci.html')).toMatch(/richiestaN\+\+;[^\n]*\n  ricerca = null;/);
  });
});

describe('seconda revisione', () => {
  it('nome scritto piu\' dettagliato: resta la riga con il suo AIC', () => {
    const p = vetCerca('synulox', db).prodotti[0], aic = p.confezioni[0].aic;
    const c = ctrl([{ farmaco: 'SYNULOX 50MG', aic }], {}, { farmacoScritto: 'Synulox 50 mg compresse' });
    expect(c.filter(x => /Validità/.test(x.campo))).toHaveLength(1);
    expect(di(c, /Validità — SYNULOX 50MG/)).toBeTruthy();
  });
  it('apomorfina non e\' stupefacente, idromorfone si\'', () => {
    expect(di(ctrl([{ farmaco: 'Emedog' }]), /Stupefacente/)).toBeUndefined();
    for (const pa of ['idromorfone', 'morfina solfato']) expect(di(ctrl([{ farmaco: 'Umano', principio_attivo: pa }]), /Stupefacente/), pa).toBeTruthy();
  });
  it('durate diverse e antimicrobico dubbio: avviso dei 5 giorni', () => {
    expect(di(ctrl([{ farmaco: 'Surolan' }], { data: '10/01/2027' }), /Validità/).note).toMatch(/5 giorni/);
  });
  it('durate diverse, gia\' spedita, data non letta: attenzione', () => {
    expect(di(ctrl([{ farmaco: 'Metacam' }], { data: '', stato: 'gia-spedita' }), /Validità/)).toMatchObject({ stato: 'attenzione' });
  });
  it('"B12" non viene spezzato', () => { expect(vetCerca('b12', db).totale).toBeLessThan(20); });
  it('niente doppio punto finale', () => {
    for (const p of vetCerca('veteglan', db).prodotti) expect(JSON.stringify(vetAdempimenti(p))).not.toMatch(/\.\."/);
  });
});
