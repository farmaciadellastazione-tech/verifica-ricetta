import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../scanner-cartella.js';

// Problemi trovati dalla revisione del codice del 02/01/2027, prima del merge.
const { scanInizia, scanControlla, scanSegnaNoto, scanCancella, scanCompleto, scanInArrivo } = globalThis;
const HTML = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../index.html'), 'utf8').replace(/\r\n/g, '\n');
const corpo = nome => (HTML.match(new RegExp(`function ${nome}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`)) || [''])[0];

function cartella() {
  const f = new Map();
  const handle = name => ({ kind: 'file', name, getFile: async () => ({ ...f.get(name) }) });
  return {
    f,
    async *values() { for (const n of [...f.keys()]) yield handle(n); },
    async getFileHandle(n) { if (!f.has(n)) throw new Error('assente'); return handle(n); },
    async removeEntry(n) { if (!f.delete(n)) throw new Error('assente'); },
  };
}

describe('nome riusato subito dallo scanner', () => {
  it('il retro con lo stesso nome del fronte appena cancellato si carica', async () => {
    const d = cartella();
    const s = await scanInizia(d);
    d.f.set('scan.jpg', { size: 5, lastModified: 1 });
    await scanControlla(d, s);
    const [p] = (await scanControlla(d, s)).pronti;
    scanSegnaNoto(s, p.nome);
    expect(await scanCancella(d, p.nome, p.file, s)).toBe(true);
    d.f.set('scan.jpg', { size: 7, lastModified: 2 }); // prima di un'altra lettura
    await scanControlla(d, s);
    expect((await scanControlla(d, s)).pronti.map(x => x.nome)).toEqual(['scan.jpg']);
  });
});

describe('scansione ancora in scrittura', () => {
  const blob = (...b) => new Blob([new Uint8Array(b)]);
  it('JPG e PNG valgono solo se c\'è la fine del file', async () => {
    expect(await scanCompleto(blob(0xFF, 0xD8, 1, 2, 0xFF, 0xD9))).toBe(true);
    expect(await scanCompleto(blob(0xFF, 0xD8, 1, 2, 0xFF, 0xD9, 0, 0))).toBe(true);
    expect(await scanCompleto(blob(0xFF, 0xD8, 1, 2, 3))).toBe(false);
    expect(await scanCompleto(blob(0x89, 0x50, 0x4E, 0x47, 1, 0x49, 0x45, 0x4E, 0x44, 1, 2, 3, 4))).toBe(true);
    expect(await scanCompleto(blob(0x89, 0x50, 0x4E, 0x47, 1, 2))).toBe(false);
    expect(await scanCompleto(blob(0, 0, 0, 0))).toBe(false);
  });
  it('non si cancella un file cambiato dopo la lettura', async () => {
    const d = cartella();
    d.f.set('a.jpg', { size: 9, lastModified: 2 });
    expect(await scanCancella(d, 'a.jpg', { size: 5, lastModified: 1 })).toBe(false);
    expect(d.f.has('a.jpg')).toBe(true);
  });
  it('il controllo avviene prima di usare l\'immagine', () => {
    const c = corpo('caricaScansione');
    expect(c.indexOf('scanCompleto(')).toBeGreaterThan(-1);
    expect(c.indexOf('scanCompleto(')).toBeLessThan(c.indexOf('ridimensionaImmagine('));
  });
});

describe('"Leggi ricetta" con una pagina in arrivo', () => {
  it('scanInArrivo vede le pagine nuove non ancora caricate, non quelle vecchie', async () => {
    const d = cartella();
    d.f.set('vecchia.jpg', { size: 5, lastModified: 1 });
    const s = await scanInizia(d);
    expect(await scanInArrivo(d, s)).toBe(false);
    d.f.set('retro.jpg', { size: 0, lastModified: 2 });
    expect(await scanInArrivo(d, s)).toBe(true);
    scanSegnaNoto(s, 'retro.jpg');
    expect(await scanInArrivo(d, s)).toBe(false);
  });
  it('analizza la cerca prima di fermare lo scanner', () => {
    const a = corpo('analizza');
    expect(a.indexOf('scanInArrivo(')).toBeGreaterThan(-1);
    expect(a.indexOf('scanInArrivo(')).toBeLessThan(a.indexOf('fermaScanner()'));
  });
});

describe('avvio dello scanner nel momento sbagliato', () => {
  it('durante l\'analisi non parte e il pulsante è spento', () => {
    expect(corpo('avviaScanner')).toMatch(/analisiInCorso\(\)/);
    expect(corpo('aggiornaBtnLeggi')).toMatch(/btn-scanner/);
  });
  it('un avvio in attesa del permesso si annulla con fermaScanner', () => {
    expect(corpo('fermaScanner')).toMatch(/scanAvvio\+\+;[\s\S]*if \(!scanSessione\) return/);
    for (const f of ['premutoScanner', 'scegliCartellaScanner']) expect(corpo(f), f).toMatch(/mio !== scanAvvio/);
  });
});

describe('una sola verifica per scansione, file fuori dal cloud', () => {
  it('una sola finestra in ascolto per volta', () => {
    expect(corpo('avviaScanner')).toMatch(/scanPrenota\(/);
  });
  it('se il file l\'ha preso un\'altra postazione la pagina si toglie', () => {
    expect(corpo('caricaScansione')).toMatch(/scanPresente\([\s\S]*images\.splice\(/);
  });
  it('non propone Immagini (spesso su OneDrive) e lo dice', () => {
    expect(HTML).not.toMatch(/startIn: 'pictures'/);
    expect(corpo('premutoScanner')).toMatch(/OneDrive/);
  });
});
